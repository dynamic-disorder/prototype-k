#!/usr/bin/env node
/**
 * Open a page in the machine's Chromium, act on it, measure it, and print one JSON report.
 *
 * The exit code is the contract: 0 when every selector was found, 1 when the page or a selector was
 * not, 2 when the arguments or the browser are wrong. The report goes to stdout and nothing else
 * does, so a caller can pipe it into a reader without filtering.
 */
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';
import { parseArgs, usage } from '../lib/args.mjs';
import { candidates, resolveChromium } from '../lib/browser.mjs';

/** A failure with the exit code it deserves. */
class InspectionFailure extends Error {
  constructor(message, code) {
    super(message);
    this.code = code;
  }
}

function fail(message, code) {
  process.stderr.write(`${message}\n`);
  process.exit(code);
}

/** The element a selector names, or `null` when the page holds none. */
async function find(page, selector, timeout) {
  const locator = page.locator(selector).first();
  try {
    await locator.waitFor({ state: 'attached', timeout });
    return locator;
  } catch {
    return null;
  }
}

async function run(plan, executablePath) {
  const report = {
    url: plan.url,
    finalUrl: '',
    title: '',
    viewport: { width: plan.width, height: plan.height },
    measures: {},
    texts: {},
    scrolls: {},
    console: [],
    screenshot: null,
  };

  let browser;

  try {
    browser = await chromium.launch({ executablePath });
    const context = await browser.newContext({
      viewport: { width: plan.width, height: plan.height },
    });
    const page = await context.newPage();

    if (plan.console) {
      page.on('console', (message) => report.console.push({ type: message.type(), text: message.text() }));
      page.on('pageerror', (error) => report.console.push({ type: 'pageerror', text: String(error) }));
    }

    await page.goto(plan.url, { waitUntil: 'load', timeout: plan.timeout });
    report.finalUrl = page.url();
    report.title = await page.title();

    for (const action of plan.actions) {
      if (action.kind === 'wait') {
        await page.waitForTimeout(action.milliseconds);
        continue;
      }

      const element = await find(page, action.selector, plan.timeout);
      if (!element) {
        throw new InspectionFailure(`no element matches "${action.selector}"`, 1);
      }

      if (action.kind === 'click') {
        await element.click({ timeout: plan.timeout });
      } else if (action.kind === 'scroll') {
        await element.evaluate((node, top) => { node.scrollTop = top; }, action.top);
        report.scrolls[action.selector] = await element.evaluate((node) => ({
          scrollTop: node.scrollTop,
          scrollHeight: node.scrollHeight,
          clientHeight: node.clientHeight,
        }));
      } else if (action.kind === 'fill') {
        await element.fill(action.text, { timeout: plan.timeout });
      } else if (action.kind === 'waitFor') {
        await element.waitFor({ state: 'visible', timeout: plan.timeout });
      }
    }

    for (const selector of plan.measures) {
      const element = await find(page, selector, plan.timeout);
      if (!element) {
        throw new InspectionFailure(`no element matches "${selector}"`, 1);
      }
      report.measures[selector] = await element.boundingBox();
    }

    for (const selector of plan.texts) {
      const element = await find(page, selector, plan.timeout);
      if (!element) {
        throw new InspectionFailure(`no element matches "${selector}"`, 1);
      }
      report.texts[selector] = (await element.innerText()).replace(/\s+/g, ' ').trim();
    }

    for (const selector of plan.scrollStates) {
      const element = await find(page, selector, plan.timeout);
      if (!element) {
        throw new InspectionFailure(`no element matches "${selector}"`, 1);
      }
      report.scrolls[selector] = await element.evaluate((node) => ({
        scrollTop: node.scrollTop,
        scrollHeight: node.scrollHeight,
        clientHeight: node.clientHeight,
      }));
    }

    if (plan.screenshot) {
      fs.mkdirSync(path.dirname(path.resolve(plan.screenshot)), { recursive: true });
      await page.screenshot({ path: plan.screenshot });
      report.screenshot = path.resolve(plan.screenshot);
    }

    await context.close();
  } finally {
    if (browser) {
      await browser.close();
    }
  }

  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
}

const { plan, error, help } = parseArgs(process.argv.slice(2));

if (help) {
  process.stdout.write(usage);
  process.exit(0);
}

if (error) {
  fail(`${error}\n\n${usage}`, 2);
}

const executablePath = resolveChromium();
if (!executablePath) {
  fail(
    `no Chromium, Chrome or Edge was found. Install one, or set CHROMIUM_PATH.\nLooked for:\n${candidates()
      .map((file) => `  ${file}`)
      .join('\n')}`,
    2,
  );
}

try {
  await run(plan, executablePath);
} catch (failure) {
  if (failure instanceof InspectionFailure) {
    fail(failure.message, failure.code);
  }
  fail(String(failure && failure.message ? failure.message : failure), 1);
}
