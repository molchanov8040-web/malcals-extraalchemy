/* Route requests from a non-active GM through the active GM's Socketlib handlers. */
(() => {
  const E = globalThis.EA;
  if (!E || E.__multiGMRequestRoutingV2) return;
  E.__multiGMRequestRoutingV2 = true;

  const previousRequest = E.request;
  const notifyResult = result => {
    if (result?.research) {
      E.popup?.("Исследование", `<p>Открыт аспект: <b>${E.esc(E.aspects[result.aspect] || result.aspect)}: ${result.value}</b>.</p>`, { ok: { label: "Понятно" } });
    } else if (result?.message) globalThis.ui?.notifications?.info?.(result.message);
    Hooks.callAll("eaStockChanged");
    return result;
  };

  E.request = async request => {
    const activeGMId = game.users?.activeGM?.id;
    if (!game.user?.isGM || game.user.id === activeGMId) {
      if (typeof previousRequest !== "function") throw new Error("Базовый обработчик алхимии не загружен.");
      return previousRequest(request);
    }

    const action = request?.type;
    if (!["gather", "research", "brew"].includes(action)) throw new Error("Эта операция не поддерживается через Socketlib.");
    if (!activeGMId) throw new Error("Нет подключённого активного ведущего.");
    if (!globalThis.socketlib?.registerModule) throw new Error("Socketlib недоступен. Проверьте, что модуль загружен.");

    try {
      const socket = globalThis.socketlib.registerModule(E.id);
      if (!socket?.executeAsUser) throw new Error("Socketlib не поддерживает адресную передачу активному ведущему.");
      const { userId: _ignoredUserId, total: _ignoredTotal, ...payload } = request || {};
      const packet = {
        ...payload,
        type: action,
        requestId: request?.requestId || foundry.utils.randomID()
      };
      const handler = action === "gather" ? "eaGather" : action === "research" ? "eaResearch" : "eaBrew";
      // executeAsGM runs locally when invoked by any GM. Target the active GM
      // explicitly so secondary-GM requests use the same authoritative queue.
      const result = await socket.executeAsUser(handler, activeGMId, packet);
      return notifyResult(result);
    } catch (error) {
      console.error(`${E.id} | Secondary GM request failed`, error);
      globalThis.ui?.notifications?.error?.(error?.message || "Не удалось передать запрос активному ведущему.");
      throw error;
    }
  };
})();
