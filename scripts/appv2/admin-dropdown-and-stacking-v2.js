/* Herb editor dropdowns and safe stacking for crafted items. */
(() => {
  const E = globalThis.EA;
  if (!E || E.__adminDropdownStackingV2) return;
  E.__adminDropdownStackingV2 = true;
  E.version = "0.9.8";

  const esc = value => E.esc(String(value ?? ""));
  const norm = value => String(value ?? "").trim().replace(/\s+/g, " ").toLocaleLowerCase();
  const getOverrides = () => game.settings.get(E.id, "herbOverrides") || {};

  // A saved aspect selection is the complete list, so deselected seed aspects stay removed.
  const previousHerbSeeds = E.herbSeeds;
  E.herbSeeds = () => {
    const overrides = getOverrides();
    return previousHerbSeeds().map(herb => {
      const saved = overrides[herb.ingredientId];
      return saved && Object.hasOwn(saved, "aspects")
        ? { ...herb, aspects: { ...saved.aspects } }
        : herb;
    });
  };

  E.openLibrary = () => {
    if (!game.user?.isGM) return ui.notifications.warn("Библиотека доступна только мастеру.");
    const draw = () => {
      const herbs = E.herbSeeds();
      const configuredRegions = E.getState?.()?.configuration?.territories || [];
      const regions = [...new Set([...configuredRegions, ...herbs.flatMap(herb => herb.regions)])].sort((a, b) => a.localeCompare(b, "ru"));
      const rows = herbs.map(herb => {
        const selected = Object.keys(herb.aspects);
        const aspectOptions = Object.entries(E.aspects).map(([key, label]) => `<option value="${esc(key)}"${selected.includes(key) ? " selected" : ""}>${esc(label)} (${esc(key)})</option>`).join("");
        const regionOptions = regions.map(region => `<option value="${esc(region)}"${herb.regions.includes(region) ? " selected" : ""}>${esc(region)}</option>`).join("");
        const quantityFields = Object.entries(E.aspects).map(([key, label]) => {
          const value = Number(herb.aspects[key] ?? 1);
          return `<label data-aspect-qty-row="${esc(herb.ingredientId)}:${esc(key)}"${selected.includes(key) ? "" : " hidden"}>${esc(label)}<input type="number" min="1" step="1" data-aspect-qty="${esc(herb.ingredientId)}:${esc(key)}" value="${Number.isInteger(value) && value > 0 ? value : 1}"></label>`;
        }).join("");
        const typeChecks = E.goals.map(([type, label]) => `<label class="ea-check"><input type="checkbox" data-herb-type="${esc(herb.ingredientId)}" value="${esc(type)}"${herb.types.includes(type) ? " checked" : ""}>${esc(label)}</label>`).join("");
        return `<details class="ea-herb-edit"><summary>${esc(herb.name)}</summary><div class="ea-herb-edit-fields"><label>Аспекты — можно выбрать несколько<select multiple data-herb-aspects="${esc(herb.ingredientId)}">${aspectOptions}</select></label><div class="ea-herb-aspect-quantities">${quantityFields}</div><label>Местности — можно выбрать несколько<select multiple data-herb-regions="${esc(herb.ingredientId)}">${regionOptions}</select></label><fieldset><legend>Типы</legend>${typeChecks}</fieldset><button type="button" data-save-herb="${esc(herb.ingredientId)}">Сохранить</button></div></details>`;
      }).join("");
      new Dialog({
        title: "Библиотека трав — редактирование",
        content: `<section class="ea-panel"><p>Изменения сохраняются в данных мира и отражаются в компендиуме.</p>${rows}</section>`,
        buttons: { close: { label: "Закрыть" } },
        render: html => {
          const root = html?.[0] ?? html;
          root.querySelectorAll("[data-herb-aspects]").forEach(select => select.addEventListener("change", () => {
            const id = select.dataset.herbAspects;
            const chosen = new Set([...select.selectedOptions].map(option => option.value));
            root.querySelectorAll(`[data-aspect-qty-row^="${CSS.escape(id)}:"]`).forEach(row => {
              row.hidden = !chosen.has(row.dataset.aspectQtyRow.slice(id.length + 1));
            });
          }));
          root.querySelectorAll("[data-save-herb]").forEach(button => button.addEventListener("click", async () => {
            const id = button.dataset.saveHerb;
            const aspectSelect = root.querySelector(`[data-herb-aspects="${CSS.escape(id)}"]`);
            const regionSelect = root.querySelector(`[data-herb-regions="${CSS.escape(id)}"]`);
            const aspects = {};
            for (const option of aspectSelect.selectedOptions) {
              const value = Number(root.querySelector(`[data-aspect-qty="${CSS.escape(id)}:${CSS.escape(option.value)}"]`)?.value);
              if (!Number.isInteger(value) || value <= 0) return ui.notifications.warn(`Укажите целое количество больше нуля для аспекта «${E.aspects[option.value] || option.value}».`);
              aspects[option.value] = value;
            }
            const selectedRegions = [...regionSelect.selectedOptions].map(option => option.value);
            const types = [...root.querySelectorAll(`[data-herb-type="${CSS.escape(id)}"]:checked`)].map(input => input.value);
            if (!Object.keys(aspects).length || !selectedRegions.length || !types.length) return ui.notifications.warn("Выберите хотя бы один аспект, одну местность и один тип.");
            try {
              const overrides = foundry.utils.deepClone(getOverrides());
              overrides[id] = { ...(overrides[id] || {}), aspects, regions: selectedRegions, types };
              await game.settings.set(E.id, "herbOverrides", overrides);
              const herb = E.herb(id);
              const pack = await E.ensureHerbLibrary?.();
              const document = (await pack?.getDocuments?.() || []).find(item => E.herbFlag(item)?.ingredientId === id);
              if (pack && document) {
                const description = `<p>${esc(herb.description || "")}</p><p><b>Типы:</b> ${herb.types.map(type => E.goals.find(entry => entry[0] === type)?.[1] || type).map(esc).join(", ")}</p><p><b>Местности:</b> ${herb.regions.map(esc).join(", ")}</p><p><b>Аспекты:</b> ${Object.entries(herb.aspects).map(([key, value]) => `${esc(E.aspects[key] || key)}: ${value}`).join(", ")}</p>`;
                await pack.configure({ locked: false });
                try {
                  await document.update({
                    "system.description.value": description,
                    [`flags.${E.id}.library-herb.aspects`]: herb.aspects,
                    [`flags.${E.id}.library-herb.regions`]: herb.regions,
                    [`flags.${E.id}.library-herb.types`]: herb.types
                  });
                } finally { await pack.configure({ locked: true }); }
              }
              ui.notifications.info(`${herb?.name || id}: данные сохранены.`);
              draw();
            } catch (error) {
              console.error(`${E.id} | Failed to save herb data`, error);
              ui.notifications.error("Не удалось сохранить данные растения. Проверьте права на мир и компендиум.");
            }
          }));
        }
      }).render(true);
    };
    draw();
  };

  // Catch outputs that the older resolver creates separately (including Food/other consumables).
  const previousResolveBrew = E.resolveBrew;
  if (typeof previousResolveBrew === "function") {
    E.resolveBrew = async request => {
      const actor = game.actors?.get(request?.actorId);
      if (!actor || typeof actor.createEmbeddedDocuments !== "function") return previousResolveBrew(request);
      const originalCreate = actor.createEmbeddedDocuments;
      actor.createEmbeddedDocuments = async function (documentName, documents, options) {
        if (documentName !== "Item" || !Array.isArray(documents) || documents.length !== 1) return originalCreate.call(this, documentName, documents, options);
        const incoming = documents[0];
        const incomingOrigin = foundry.utils.getProperty(incoming, `flags.${E.id}.craftedFrom`) || {};
        const incomingRecipe = incomingOrigin.recipeId || foundry.utils.getProperty(incoming, `flags.${E.id}.recipeId`) || request?.recipeId;
        const incomingUuid = incomingOrigin.uuid || null;
        const sameItem = item => item.type === incoming.type && norm(item.name) === norm(incoming.name)
          && (item.system?.type?.value ?? null) === (incoming.system?.type?.value ?? null);
        const candidates = [...(this.items || [])].filter(sameItem);
        let match = candidates.find(item => {
          const origin = item.getFlag?.(E.id, "craftedFrom") || {};
          const recipeId = origin.recipeId || item.getFlag?.(E.id, "recipeId");
          const sourceUuid = origin.uuid || item.getFlag?.("dnd5e", "sourceId");
          return incomingUuid ? sourceUuid === incomingUuid : recipeId === incomingRecipe;
        });
        if (!match) {
          const untagged = candidates.filter(item => {
            const origin = item.getFlag?.(E.id, "craftedFrom") || {};
            return !origin.uuid && !origin.recipeId && !item.getFlag?.(E.id, "recipeId") && !item.getFlag?.("dnd5e", "sourceId");
          });
          if (untagged.length === 1) match = untagged[0];
        }
        if (!match) return originalCreate.call(this, documentName, documents, options);
        const current = Number(match.system?.quantity);
        const increment = Number(incoming.system?.quantity);
        const next = (Number.isFinite(current) && current > 0 ? current : 0) + (Number.isFinite(increment) && increment > 0 ? increment : 1);
        await match.update({
          "system.quantity": next,
          [`flags.${E.id}.craftedFrom`]: { ...(incomingOrigin || {}), recipeId: incomingRecipe, ...(incomingUuid ? { uuid: incomingUuid } : {}) }
        });
        return [match];
      };
      try { return await previousResolveBrew(request); }
      finally { actor.createEmbeddedDocuments = originalCreate; }
    };
  }
})();
