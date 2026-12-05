window.__ModuleLoader__.load({
  id: "dsh-balance-pill",
  factory: (require) => {
    var module = { exports: {} };
    var exports = module.exports;
    var react = require("react");

    function currencySymbol(currency) {
      return currency === "CNY" ? "\u00a5" : "$";
    }

    function formatAmount(amount) {
      var n = Number(amount);
      if (!isFinite(n)) return null;
      if (n > 0 && n < 0.01) return "<0.01";
      return n.toFixed(2);
    }

    function walletText(wallets) {
      if (!Array.isArray(wallets)) return null;
      var parts = [];
      for (var i = 0; i < wallets.length; i++) {
        var text = formatAmount(wallets[i].balance);
        if (text === null) continue;
        parts.push(currencySymbol(wallets[i].currency) + text);
      }
      return parts.length ? parts.join(" / ") : null;
    }

    function isGoogleProvider(provider) {
      return typeof provider === "string" && (provider === "google" || provider.indexOf("google") === 0);
    }

    function accountMetadata() {
      var boot = window.__DSH_BOOT__;
      var version = boot && boot.release && boot.release.version ? String(boot.release.version) : "0.2.2-rc.1";
      var locale = (navigator.language || "en").toLowerCase().indexOf("zh") === 0 ? "zh_CN" : "en_US";
      return {
        version: version,
        locale: locale,
        timezoneOffsetSeconds: -new Date().getTimezoneOffset() * 60
      };
    }

    var pillStyle = {
      display: "inline-flex",
      alignItems: "center",
      gap: "4px",
      padding: "2px 8px",
      borderRadius: "8px",
      fontSize: "12px",
      lineHeight: "18px",
      color: "var(--dsw-alias-label-secondary)",
      background: "var(--dsw-alias-bg-layer-2)",
      border: "0.5px solid var(--dsw-alias-border-l3)",
      whiteSpace: "nowrap"
    };

    function apply(ctx) {
      function BalancePill() {
        var state = react.useState(null);
        var balance = state[0];
        var setBalance = state[1];
        var warned = react.useRef(false);

        react.useEffect(function () {
          var alive = true;
          function load() {
            Promise.resolve()
              .then(function () {
                if (!ctx.remote || !ctx.remote.account) throw new Error("account remote unavailable");
                return ctx.remote.account.getBalance(accountMetadata());
              })
              .then(function (result) {
                if (!alive) return;
                setBalance(result && result.ok ? result.value : null);
              })
              .catch(function (error) {
                if (!alive) return;
                setBalance(null);
                if (!warned.current) {
                  warned.current = true;
                  console.warn("[balance-pill] balance read failed", error);
                }
              });
          }
          load();
          var timer = window.setInterval(function () {
            if (!document.hidden) load();
          }, 180000);
          function onVisible() {
            if (!document.hidden) load();
          }
          document.addEventListener("visibilitychange", onVisible);
          window.addEventListener("focus", onVisible);
          return function () {
            alive = false;
            window.clearInterval(timer);
            document.removeEventListener("visibilitychange", onVisible);
            window.removeEventListener("focus", onVisible);
          };
        }, []);

        if (!balance || balance.status !== "ready") return null;
        var main = walletText(balance.value);
        if (!main) return null;
        var bonusWallets = (balance.bonusWallets || []).filter(function (wallet) {
          return Number(wallet.balance) > 0;
        });
        var bonus = walletText(bonusWallets);
        var label = bonus ? main + " \u00b7 " + bonus + " bonus" : main;
        return react.createElement("span", {
          "data-composer-stat": "balance",
          title: "DeepSeek Platform account balance. Refreshes every 3 minutes and when the window regains focus.",
          style: pillStyle
        }, label);
      }

      // The Gemini API exposes no balance for an API key, so the Google entry
      // states the limitation instead of showing a number. It appears only while
      // the Session's selection names a Google provider.
      function GooglePill(props) {
        var selection = props.useProjection("modelSelection");
        if (!selection) return null;
        var selected = selection.next !== null && selection.next !== undefined ? selection.next : selection.lastUsed;
        if (!selected || !isGoogleProvider(selected.provider)) return null;
        return react.createElement("span", {
          "data-composer-stat": "google-balance",
          title: "Google AI Studio exposes no balance API for an API key. Prepaid credits are shown in AI Studio under Billing.",
          style: pillStyle
        }, "Google: n/a");
      }

      ctx.slots.inject("conversation.composer.dock", function* () {
        yield ctx.slots.register({
          name: "conversation.composer.dock",
          id: "balance",
          order: 2
        }, BalancePill);
        yield ctx.slots.register({
          name: "conversation.composer.dock",
          id: "google-balance",
          order: 3
        }, GooglePill);
      });
    }

    exports.apply = apply;
    exports.inject = ["slots", "remote", "remote.account"];
    return module.exports;
  }
});
