// Proves the pass and fail paths of the judges and the fit arithmetic without a
// GPU, then wires two probes to a fake Ollama so the HTTP shape is exercised too.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';

import {
  judgeTools,
  judgeToolsTurn2,
  judgeChat,
  judgeVision,
  judgeEmbed,
  judgeTranslate,
  judgeClassify,
  judgeYesNo,
  judgeChoice,
  capabilityGap,
  toolCalls,
  PROBES,
} from '../scripts/lib/probes.mjs';
import { fitCheck, residency, loadedEntry, installedModels, residentVramBytes } from '../scripts/lib/ollama.mjs';

test('tools judge accepts a structured call and rejects prose', () => {
  assert.equal(judgeTools([{ name: 'read_file', args: { path: 'answer.txt' } }]).pass, true);
  assert.equal(judgeTools([]).pass, false);
  assert.equal(judgeTools([{ name: 'read_file', args: { path: 'other.txt' } }]).pass, false);
  assert.equal(judgeTools([{ name: 'word_count', args: { text: 'x' } }]).pass, false);
});

test('second turn requires the schema and the copied argument', () => {
  assert.equal(judgeToolsTurn2([{ name: 'word_count', args: { text: 'forty-two widgets' } }]).pass, true);
  assert.equal(judgeToolsTurn2([{ name: 'word_count', args: { text: 'widgets' } }]).pass, false);
  assert.equal(judgeToolsTurn2([{ name: 'read_file', args: {} }]).pass, false);
});

test('tool arguments are parsed from a string payload', () => {
  const calls = toolCalls({ tool_calls: [{ function: { name: 'read_file', arguments: '{"path":"answer.txt"}' } }] });
  assert.deepEqual(calls, [{ name: 'read_file', args: { path: 'answer.txt' } }]);
});

test('chat judge needs the right number', () => {
  assert.equal(judgeChat('51').pass, true);
  assert.equal(judgeChat('The answer is 51.').pass, true);
  assert.equal(judgeChat('54').pass, false);
  assert.equal(judgeChat('').pass, false);
});

test('vision judge needs the colour', () => {
  assert.equal(judgeVision('Red').pass, true);
  assert.equal(judgeVision('a red square').pass, true);
  assert.equal(judgeVision('blue').pass, false);
});

test('embed judge needs distinct, non-degenerate vectors', () => {
  const ok = judgeEmbed({ embeddings: [[0.1, 0.2], [0.9, 0.4]] });
  assert.equal(ok.pass, true);
  assert.equal(judgeEmbed({ embeddings: [[0.1, 0.2]] }).pass, false);
  assert.equal(judgeEmbed({ embeddings: [[0.1, 0.2], [0.1, 0.2]] }).pass, false);
  assert.equal(judgeEmbed({ embeddings: [[0, 0], [1, 1]] }).pass, false);
});

test('translate judge rejects an echo and English output', () => {
  assert.equal(judgeTranslate('Kissa nukkuu lämpimällä peitolla.').pass, true);
  assert.equal(judgeTranslate('The cat sleeps on the warm blanket.').pass, false);
  assert.equal(judgeTranslate('Translate this English sentence to Finnish.').pass, false);
});

test('classify judge wants exactly one label', () => {
  assert.equal(judgeClassify('DOCS').pass, true);
  assert.equal(judgeClassify('BUG or DOCS').pass, false);
  assert.equal(judgeClassify('nonsense').pass, false);
});

test('decision judges read probabilities, not prose', () => {
  assert.equal(judgeYesNo({ answers: { refund: { type: 'noul', noul: 0.98 } } }).pass, true);
  assert.match(judgeYesNo({ answers: { refund: { noul: 0.98 } } }).why, /yes at 98%/);
  assert.equal(judgeYesNo({ answers: { refund: { noul: 0.4 } } }).pass, false);
  assert.equal(judgeYesNo({}).pass, false);

  const docs = { answers: { kind: { type: 'choice', choice: 'DOCS', probabilities: { BUG: 0.25, DOCS: 0.74 }, confidence: 0.6 } } };
  assert.equal(judgeChoice(docs).pass, true);
  assert.match(judgeChoice(docs).why, /DOCS at 60%/);

  const bug = { answers: { kind: { choice: 'BUG', probabilities: { BUG: 0.67, DOCS: 0.25 } } } };
  assert.equal(judgeChoice(bug).pass, false);
  assert.match(judgeChoice(bug).why, /chose BUG instead of DOCS/);
  assert.equal(judgeChoice({}).pass, false);
});

test('a decision model is not asked a prose question', () => {
  assert.match(capabilityGap('classify', ['decision']), /needs completion/);
  assert.equal(capabilityGap('decision', ['decision']), null);
  assert.match(capabilityGap('decision', ['completion']), /needs decision/);
});

test('fit arithmetic refuses a window the payload plus reserve cannot fit', () => {
  const bad = fitCheck({ servedContext: 16384, promptTokens: 22804, maxTokens: 8192, reserveTokens: 4096 });
  assert.equal(bad.ok, false);
  assert.equal(bad.shortfall, 22804 - (16384 - 8192 - 4096));
  const good = fitCheck({ servedContext: 40960, promptTokens: 22804, maxTokens: 8192, reserveTokens: 4096 });
  assert.equal(good.ok, true);
  assert.equal(fitCheck({ servedContext: 32768, promptTokens: 22804, maxTokens: 8192, reserveTokens: 4096 }).ok, false);
  assert.equal(fitCheck({ servedContext: null, promptTokens: 22804, maxTokens: 8192, reserveTokens: 4096 }).ok, false);
});

test('residency reads the GPU share from /api/ps', () => {
  const entry = { name: 'm', size: 100, size_vram: 49.01, context_length: 32768 };
  const live = residency(entry);
  assert.equal(live.gpu_pct, 49);
  assert.equal(live.context_length, 32768);
  assert.equal(loadedEntry({ models: [entry] }, 'm').size, 100);
  assert.deepEqual(installedModels({ models: [{ name: 'b' }, { name: 'a' }] }), ['a', 'b']);
});

test('resident VRAM counts the measured model too, and ignores the CPU share', () => {
  const ps = {
    models: [
      { name: 'measured:1', size: 100, size_vram: 60 },
      { name: 'other:1', size: 40, size_vram: 25 },
      { name: 'cpu-only:1', size: 30, size_vram: 0 },
      { name: 'no-vram-field:1', size: 20 },
    ],
  };
  assert.equal(residentVramBytes(ps), 85);
  assert.equal(residentVramBytes({}), 0);
});

// A fake Ollama: enough of the API for the two probes, with a switch for the
// failing shape so a false pass in the wiring cannot go unnoticed.
function fakeOllama({ toolCall = true, truncated = false } = {}) {
  const calls = [];
  const server = createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      const payload = body ? JSON.parse(body) : {};
      calls.push({ url: req.url, payload });
      res.setHeader('content-type', 'application/json');
      if (req.url === '/api/tags') {
        res.end(JSON.stringify({ models: [{ name: 'fake:1' }] }));
        return;
      }
      if (req.url === '/api/chat') {
        const turn = payload.messages.filter((m) => m.role === 'tool').length;
        if (turn === 0) {
          const message = toolCall
            ? { role: 'assistant', content: '', tool_calls: [{ function: { name: 'read_file', arguments: { path: 'answer.txt' } } }] }
            : { role: 'assistant', content: 'I would read the file for you.' };
          res.end(JSON.stringify({ message, done_reason: 'stop', eval_count: 12, prompt_eval_count: 100 }));
          return;
        }
        if (truncated) {
          res.end(JSON.stringify({
            message: { role: 'assistant', content: '<think>the text is forty-two widgets, so the count is two' },
            done_reason: 'length',
            eval_count: 128,
            prompt_eval_count: 100,
          }));
          return;
        }
        const message = toolCall
          ? { role: 'assistant', content: '', tool_calls: [{ function: { name: 'word_count', arguments: { text: 'forty-two widgets' } } }] }
          : { role: 'assistant', content: 'The file says forty-two widgets.' };
        res.end(JSON.stringify({ message, done_reason: 'stop', eval_count: 12, prompt_eval_count: 100 }));
        return;
      }
      res.statusCode = 404;
      res.end('{}');
    });
  });
  return new Promise((done) => {
    server.listen(0, '127.0.0.1', () => done({ server, calls, port: server.address().port }));
  });
}

function chatFor(port) {
  return async (body) => {
    const res = await fetch(`http://127.0.0.1:${port}/api/chat`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    return res.json();
  };
}

test('the tools probe passes against a structured fake and fails against prose', async () => {
  const good = await fakeOllama({ toolCall: true });
  try {
    const pass = await PROBES.tools({ chat: chatFor(good.port) }, 'fake:1', 5000);
    assert.equal(pass.pass, true);
    assert.match(pass.why, /schema held/);
  } finally {
    good.server.close();
  }

  const bad = await fakeOllama({ toolCall: false });
  try {
    const fail = await PROBES.tools({ chat: chatFor(bad.port) }, 'fake:1', 5000);
    assert.equal(fail.pass, false);
    assert.match(fail.why, /no tool call returned/);
  } finally {
    bad.server.close();
  }
});

test('a budget cut inside an in-band think block is named, not read as prose', async () => {
  const cut = await fakeOllama({ truncated: true });
  try {
    const fail = await PROBES.tools({ chat: chatFor(cut.port) }, 'fake:1', 5000);
    assert.equal(fail.pass, false);
    assert.match(fail.why, /512-token budget ended inside a <think>/);
  } finally {
    cut.server.close();
  }
});
