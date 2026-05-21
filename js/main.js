(() => {
  const schema = window.FUNERAL_SCHEMA;
  const E = window.FuneralEngine;
  const UI = window.FuneralUI;
  const Vault = window.NedVault;

  const els = {
    connection: document.getElementById("connectionStatus"),
    sync: document.getElementById("syncStatus"),
    subtitle: document.getElementById("appSubtitle"),
    banner: document.getElementById("statusBanner"),
    stepper: document.getElementById("stepper"),
    subSteps: document.getElementById("subSteps"),
    subStepMobile: document.getElementById("subStepMobile"),
    panel: document.getElementById("formPanel"),
    backStep: document.getElementById("backStepBtn"),
    nextStep: document.getElementById("nextStepBtn"),
    submit: document.getElementById("submitBtn"),
    saveDraft: document.getElementById("saveDraftBtn"),
    syncBtn: document.getElementById("syncBtn"),
    newApp: document.getElementById("newAppBtn"),
    backDash: document.getElementById("backDashboardBtn"),
  };

  let application = null;
  let uiApi = null;
  let saveTimer = null;
  let syncing = false;
  let loadedDraft = false;

  const STRUCTURAL_TRIGGERS = new Set([
    "setup_plan.cover_plan",
    "previous_policy.has_cancelled_previous_policy",
    "optional_benefits.main_family_supporter",
    "optional_benefits.main_premium_waiver",
    "optional_benefits.main_cashback",
    "payment.bank",
  ]);

  const DEPENDANT_TRIGGERS = /^(dependants\.items\.\d+\.(relationship_to_you|gender|category_all|category_restricted))$/;

  function displayId(id) {
    const digits = String(id || "").replace(/\D/g, "");
    return digits.slice(-3).padStart(3, "0") || "---";
  }

  function blankApplication() {
    const now = new Date().toISOString();
    const data = {
      setup_plan: { education_consent: true, education_consent_at: now },
      dependants: { items: [] },
      review_quote: {
        policy_name: schema.title,
        digital_discount: "5%",
        client_discount: "5%",
      },
      documents: {},
      terms: {},
    };

    for (const section of schema.sections || []) {
      if (section.type === "repeater") continue;
      for (const field of section.fields || []) {
        if (field.defaultValue !== undefined) {
          E.setByPath(data, `${section.key}.${field.key}`, field.defaultValue);
        }
      }
    }
    E.computeDerivedFields(schema, data);

    return {
      id: crypto.randomUUID(),
      productKey: schema.productKey,
      version: schema.version,
      state: schema.workflow.initial,
      syncState: "local",
      createdAt: now,
      updatedAt: now,
      uiState: { wizardStep: 1, subStepIdx: 0 },
      data,
    };
  }

  async function loadApplication() {
    const list = await Vault.listApplications();
    if (list.length) {
      list.sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt));
      loadedDraft = true;
      return list[0];
    }
    loadedDraft = false;
    return blankApplication();
  }

  function updateChrome() {
    els.subtitle.textContent = `Continue working on application #${displayId(application.id)}`;
    els.banner.hidden = false;
    els.banner.className = "banner banner--info";
    els.banner.textContent = loadedDraft
      ? "Editing existing draft application. Form data has been loaded."
      : "New application started. Complete each sub-step below.";
    updateNavButtons();
  }

  function updateNavButtons() {
    const step = UI.getUiState().wizardStep;
    const subIdx = UI.getUiState().subStepIdx;
    const count = uiApi?.getSectionCount?.() || 0;

    if (step === 1) {
      els.backStep.disabled = subIdx <= 0;
      els.nextStep.hidden = false;
      els.submit.hidden = true;
      els.nextStep.textContent = count > 0 && subIdx >= count - 1 ? "Review & Submit" : "Next";
    } else {
      els.backStep.disabled = false;
      els.nextStep.hidden = true;
      els.submit.hidden = false;
    }
  }

  function scheduleSave() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => persist("auto"), 400);
  }

  async function persist(reason) {
    application.updatedAt = new Date().toISOString();
    application.uiState = UI.getUiState();
    await Vault.saveApplication(application);
    if (reason !== "auto") {
      els.sync.textContent =
        application.state === "SUBMITTED" && application.syncState !== "synced"
          ? "Saved — pending sync"
          : "Draft saved locally";
    }
  }

  function shouldRerender(key) {
    if (UI.getUiState().wizardStep === 2) return true;
    if (STRUCTURAL_TRIGGERS.has(key)) return true;
    if (DEPENDANT_TRIGGERS.test(key)) return true;
    if (/^optional_benefits\.main_(family_supporter_amount|family_supporter_period|premium_waiver_period)$/.test(key)) {
      return true;
    }
    return false;
  }

  function captureFocus() {
    const el = document.activeElement;
    if (!el?.id) return null;
    const tag = (el.tagName || "").toLowerCase();
    if (tag !== "input" && tag !== "select" && tag !== "textarea") return null;
    let start = null;
    let end = null;
    try {
      if (typeof el.selectionStart === "number") {
        start = el.selectionStart;
        end = el.selectionEnd;
      }
    } catch (_) {}
    return { id: el.id, start, end };
  }

  function restoreFocus(snapshot) {
    if (!snapshot?.id) return;
    const el = document.getElementById(snapshot.id);
    if (!el || typeof el.focus !== "function") return;
    el.focus();
    if (snapshot.start != null && typeof el.setSelectionRange === "function") {
      try {
        el.setSelectionRange(snapshot.start, snapshot.end);
      } catch (_) {}
    }
  }

  function repairStoredBooleans(data) {
    function walk(obj, path = "") {
      if (!obj || typeof obj !== "object") return;
      if (Array.isArray(obj)) {
        obj.forEach((item, i) => walk(item, `${path}[${i}]`));
        return;
      }
      for (const [key, val] of Object.entries(obj)) {
        const fullKey = path ? `${path}.${key}` : key;
        if (val === "true" || val === "false") {
          const { field } = E.findFieldByKey(schema, fullKey);
          if (field?.type === "boolean" || fullKey.startsWith("terms.")) {
            obj[key] = val === "true";
          }
        } else if (val && typeof val === "object") {
          walk(val, fullKey);
        }
      }
    }
    walk(data);
  }

  function paint() {
    const focus = captureFocus();
    E.computeDerivedFields(schema, application.data);
    uiApi = UI.render({
      schema,
      state: application.data,
      applicationId: application.id,
      mounts: {
        stepper: els.stepper,
        subSteps: els.subSteps,
        subStepMobile: els.subStepMobile,
        panel: els.panel,
      },
      onChange: (key, value, meta = {}) => {
        const normalized =
          typeof value === "boolean"
            ? value
            : meta.blur
            ? E.normalizeOnBlur(key, value, schema)
            : E.normalizeInput(key, value, schema);
        E.setByPath(application.data, key, normalized);
        application.syncState = "local";
        UI.clearFieldError(key);
        scheduleSave();
        if (shouldRerender(key)) {
          paint();
        } else if (meta.blur) {
          E.computeDerivedFields(schema, application.data);
        }
      },
      handlers: {
        onAdd: async () => {
          const items = E.getByPath(application.data, "dependants.items") || [];
          if (items.length >= 29) return;
          items.push({});
          E.setByPath(application.data, "dependants.items", items);
          application.syncState = "local";
          await persist("manual");
          paint();
        },
        onRemove: async (idx) => {
          const items = E.getByPath(application.data, "dependants.items") || [];
          items.splice(idx, 1);
          E.setByPath(application.data, "dependants.items", items);
          application.syncState = "local";
          await persist("manual");
          paint();
        },
      },
      onUiChange: () => {
        scheduleSave();
        updateNavButtons();
      },
      onFileQueued: async (fileRecord) => {
        await Vault.queueFile({
          id: crypto.randomUUID(),
          ...fileRecord,
          syncState: "pending",
          queuedAt: new Date().toISOString(),
        });
        application.syncState = "local";
        await persist("manual");
      },
    });
    restoreFocus(focus);
    updateNavButtons();
  }

  function focusInvalid(result) {
    if (!result?.firstKey) return;
    const key = result.firstKey;

    if (key.startsWith("documents.") || key.startsWith("terms.")) {
      if (UI.getUiState().wizardStep !== 2) UI.goWizardStep(2);
    } else if (result.firstSectionIdx >= 0) {
      if (UI.getUiState().wizardStep !== 1) UI.goWizardStep(1);
      if (UI.getUiState().subStepIdx !== result.firstSectionIdx) UI.goSubStep(result.firstSectionIdx);
    }

    setTimeout(() => {
      uiApi?.validate({ allSections: true });
      UI.scrollToField(key);
      els.banner.hidden = false;
      els.banner.className = "banner banner--error";
      els.banner.textContent = "Please correct the highlighted fields before continuing.";
      els.sync.textContent = "Please fix validation errors";
    }, 0);
  }

  async function pushToServer(app) {
    const payload = {
      id: app.id,
      productKey: app.productKey,
      version: app.version,
      state: app.state,
      createdAt: app.createdAt,
      updatedAt: app.updatedAt,
      data: app.data,
    };

    const res = await fetch("/api/submissions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (!res.ok) throw new Error(await res.text());
    return res.json();
  }

  async function syncNow() {
    if (!navigator.onLine || syncing) return;
    syncing = true;
    els.syncBtn.disabled = true;
    try {
      const pending = (await Vault.listApplications()).filter(
        (a) => a.state === "SUBMITTED" && a.syncState !== "synced"
      );
      if (!pending.length) {
        els.sync.textContent = "All synced";
        return;
      }

      els.sync.textContent = `Syncing ${pending.length}…`;
      for (const app of pending) {
        await pushToServer(app);
        app.syncState = "synced";
        app.syncedAt = new Date().toISOString();
        await Vault.saveApplication(app);
        if (app.id === application.id) application.syncState = "synced";
      }
      els.sync.textContent = "All synced";
      if (application.state === "SUBMITTED" && application.syncState === "synced") {
        els.banner.textContent = "Application submitted and synced to the server database.";
      }
    } catch (err) {
      els.sync.textContent = "Sync failed — will retry when online";
      console.error(err);
    } finally {
      syncing = false;
      els.syncBtn.disabled = false;
    }
  }

  function setOnlineState() {
    if (navigator.onLine) {
      els.connection.textContent = "Online";
      syncNow();
    } else {
      els.connection.textContent = "Offline";
      els.sync.textContent = "Offline — changes saved on device";
    }
  }

  els.backDash?.addEventListener("click", () => {
    UI.goWizardStep(1);
    UI.goSubStep(0);
    updateNavButtons();
  });

  els.backStep?.addEventListener("click", () => {
    const ui = UI.getUiState();
    if (ui.wizardStep === 2) {
      UI.goWizardStep(1);
      const count = uiApi?.getSectionCount?.() || 1;
      UI.goSubStep(Math.max(0, count - 1));
      window.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }
    if (ui.subStepIdx > 0) UI.goSubStep(ui.subStepIdx - 1);
  });

  els.nextStep?.addEventListener("click", () => {
    const ui = UI.getUiState();
    const count = uiApi.getSectionCount();
    const onLastSubStep = ui.subStepIdx >= count - 1;
    const result = uiApi.validate(onLastSubStep ? { allSections: true } : {});
    if (!result.ok) {
      focusInvalid(result);
      return;
    }

    if (!onLastSubStep) {
      UI.goSubStep(ui.subStepIdx + 1);
      return;
    }
    UI.goWizardStep(2);
    window.scrollTo({ top: 0, behavior: "smooth" });
  });

  els.submit?.addEventListener("click", async () => {
    const result = uiApi.validate({ allSections: true });
    if (!result.ok) {
      focusInvalid(result);
      return;
    }

    application.state = "SUBMITTED";
    application.syncState = "local";
    await persist("manual");
    els.banner.textContent = navigator.onLine
      ? "Application submitted. Syncing to server…"
      : "Application saved locally. It will sync when you are back online.";
    els.sync.textContent = navigator.onLine ? "Submitted — syncing…" : "Submitted (pending sync)";
    if (navigator.onLine) await syncNow();
  });

  els.saveDraft?.addEventListener("click", () => persist("manual"));
  els.syncBtn?.addEventListener("click", () => syncNow());
  els.newApp?.addEventListener("click", async () => {
    application = blankApplication();
    loadedDraft = false;
    UI.restoreUiState(application.uiState);
    await Vault.saveApplication(application);
    updateChrome();
    paint();
  });

  window.addEventListener("online", setOnlineState);
  window.addEventListener("offline", setOnlineState);

  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("./sw.js").catch(console.error);
  }

  (async function boot() {
    application = await loadApplication();
    if (application.uiState) UI.restoreUiState(application.uiState);
    if (!application.data?.dependants?.items) E.setByPath(application.data, "dependants.items", []);
    repairStoredBooleans(application.data);
    await Vault.saveApplication(application);
    updateChrome();
    setOnlineState();
    paint();
  })();
})();
