// <stdin>
var stdin_default = {
  panels: { play: { mount(ctx) {
    const { root, signal } = ctx;
    const wrap = document.createElement("section");
    wrap.style.cssText = "display:grid;gap:12px;padding:14px;border-radius:12px;border:1px solid #aa66784f";
    const state = document.createElement("strong");
    const tip = document.createElement("div");
    const text = document.createElement("div");
    text.style.cssText = "line-height:1.65;white-space:pre-wrap;overflow-wrap:anywhere";
    const row = document.createElement("div");
    row.style.cssText = "display:flex;flex-wrap:wrap;gap:10px";
    const history = document.createElement("div");
    history.style.cssText = "opacity:.85;font-size:13px;white-space:pre-wrap;overflow-wrap:anywhere;line-height:1.7";
    const err = document.createElement("div");
    err.setAttribute("role", "alert");
    const buttons = /* @__PURE__ */ new Map();
    let revision = 0;
    async function invoke(method) {
      const id = ++revision;
      try {
        const v = await ctx.invoke(method);
        if (signal.aborted || revision !== id) return;
        state.textContent = (v.matches === "continuous" ? "\u8FDE\u73A9\u7B2C" + v.match + "\u5C40 \xB7 " : v.matches === 2 ? "\u7B2C" + v.match + "/2\u5C40 \xB7 " : "") + v.status + " \xB7 " + v.steps + " \u6B65 \xB7 " + v.images + " \u5F20\u573A\u666F\u56FE" + (v.chars ? " \xB7 \u6700\u8FD1\u8BF7\u6C42\u6B63\u6587 " + v.chars + " \u5B57\u7B26" : "");
        text.textContent = v.text || "\u7B49\u5F85\u672C\u5C40\u6587\u5B57";
        tip.textContent = !v.active ? "\u8BF7\u5148\u542F\u7528\u6B64 World\u3002" : v.paused ? "\u8BF7\u5148\u6062\u590D\u8FD0\u884C\u3002" : !v.allow ? "\u8BF7\u5728\u914D\u7F6E\u91CC\u5F00\u542F\u300C\u5141\u8BB8\u64CD\u4F5C\u6E38\u620F\u300D\u3002" : v.mode ? "\u53EF\u81EA\u7531\u5207\u7A97\u3002\u6309 F8 \u6216\u505C\u6B62\u6309\u94AE\u4EA4\u8FD8\u3002" : "\u63A5\u624B\u4E00\u5C40\u53EF\u542F\u52A8\u6E38\u620F\u3002\u53EF\u81EA\u7531\u5207\u7A97\uFF0C\u627E\u8DEF\u548C\u7ED3\u7B97\u65F6\u8BF7\u4FDD\u7559\u6E38\u620F\u753B\u9762\u3002" + (v.newGame ? "\u9762\u677F\u53EF\u65B0\u5F00\u3002" : "\u9762\u677F\u4EC5\u7EED\u73A9\u3002") + (v.namedNewGame ? "\u70B9\u540D\u5F00\u64AD\u65E0\u7EED\u73A9\u65F6\u53EF\u65B0\u5F00\u3002" : "");
        if (v.closeAfterMatch) tip.textContent += " \u6307\u5B9A\u5C40\u6570\u5B8C\u6210\u540E\u9000\u51FA\u3002\u6301\u7EED\u6E38\u73A9\u4FDD\u7559\u539F\u7A97\u53E3\uFF0C\u76F4\u5230\u4EA4\u8FD8\u6216\u672C\u573A\u5230\u671F\u3002";
        history.textContent = [...v.notes].reverse().join("\n");
        for (const [key, b] of buttons) b.disabled = key === "stop" ? !v.mode : !v.active || !v.allow || v.paused || !!v.mode;
        if (method !== "status") err.textContent = "";
      } catch (e) {
        if (!signal.aborted) err.textContent = String(e);
      }
    }
    for (const [id, title] of [["play", "\u63A5\u624B\u4E00\u5C40"], ["playTwo", "\u8FDE\u73A9\u4E24\u5C40"], ["continuous", "\u6301\u7EED\u6E38\u73A9"], ["explore", "\u53EA\u63A2\u7D22\u9152\u5427"], ["step", "\u53EA\u8D70\u4E00\u6B65"], ["manual", "\u624B\u52A8\u5DE5\u5177\u6A21\u5F0F"], ["stop", "\u505C\u6B62\u5E76\u4EA4\u8FD8"]]) {
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = title;
      b.addEventListener("click", () => void invoke(id), { signal });
      b.disabled = true;
      b.style.cssText = "padding:7px 13px;border-radius:8px;border:1px solid #a67586;cursor:pointer";
      if (id === "play") b.style.cssText += ";color:white;background:#993852";
      row.append(b);
      buttons.set(id, b);
    }
    wrap.append(state, tip, row, err, text, history);
    root.replaceChildren(wrap);
    void invoke("status");
    ctx.interval(() => void invoke("status"), 1600);
  } } }
};
export {
  stdin_default as default
};
