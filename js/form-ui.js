const FuneralUI = (() => {
  const ui = { wizardStep: 1, subStepIdx: 0 };
  let lastArgs = null;
  let apiRef = null;

  function node(tag, attrs = {}, children = []) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (k === "className") el.className = v;
      else if (k === "text") el.textContent = v;
      else if (k.startsWith("on") && typeof v === "function") el.addEventListener(k.slice(2).toLowerCase(), v);
      else if (v != null && v !== false) el.setAttribute(k, String(v));
    }
    for (const child of children) if (child) el.appendChild(child);
    return el;
  }

  function options(schema, field, state, context) {
    return FuneralEngine.resolveOptions(schema, field, state, context);
  }

  function renderStepper(mount, step) {
    mount.innerHTML = "";
    const steps = [
      { n: 1, label: "Fill Application Form" },
      { n: 2, label: "Review & Submit" },
    ];
    const row = node("div", { className: "stepper-row" });
    steps.forEach((s, i) => {
      const active = step === s.n;
      const done = step > s.n;
      row.appendChild(
        node("div", { className: "step-item" }, [
          node("div", {
            className: "step-dot" + (active ? " is-active" : "") + (done ? " is-done" : ""),
            text: done ? "✓" : String(s.n),
          }),
          node("div", { className: "step-label" + (active || done ? " is-active" : ""), text: s.label }),
        ])
      );
      if (i < steps.length - 1) {
        row.appendChild(node("div", { className: "step-line" + (done ? " is-done" : "") }));
      }
    });
    mount.appendChild(row);
  }

  function renderSubSteps(mount, sections, activeIdx, onPick) {
    mount.innerHTML = "";
    const wrap = node("div", { className: "substep-scroll" });
    const row = node("div", { className: "substep-row", role: "tablist" });

    sections.forEach((section, i) => {
      const num = `1.${i + 1}`;
      const active = i === activeIdx;
      row.appendChild(
        node("button", {
          type: "button",
          className: "substep-btn" + (active ? " is-active" : ""),
          role: "tab",
          "aria-selected": active ? "true" : "false",
          "aria-current": active ? "step" : null,
          onclick: () => onPick(i),
        }, [
          node("span", { className: "substep-num", text: num }),
          node("span", { className: "substep-title", text: section.title }),
        ])
      );
    });

    row.appendChild(node("span", { className: "substep-more", text: "›", "aria-hidden": "true" }));
    wrap.appendChild(row);
    mount.appendChild(wrap);
  }

  function renderMobileSubStep(mount, sections, activeIdx) {
    if (!mount) return;
    const section = sections[activeIdx];
    if (!section) {
      mount.hidden = true;
      return;
    }
    mount.hidden = false;
    mount.textContent = `Step 1.${activeIdx + 1} — ${section.title}`;
  }

  function renderInfo(field) {
    return node("div", { className: "info-box", "data-span": "full" }, [
      node("div", { className: "info-title", text: field.label || "Info" }),
      node("div", { className: "info-body", text: field.content || "" }),
    ]);
  }

  function renderControl({ schema, section, field, state, itemIndex, onChange }) {
    const E = FuneralEngine;
    const context =
      section.key === "dependants" && Number.isInteger(itemIndex)
        ? { basePath: `dependants.items.${itemIndex}` }
        : undefined;

    if (field.userside === false) return null;
    if (!E.isFieldVisible(field, state, context)) return null;
    if (field.type === "info") return renderInfo(field);

    const fullKey = E.fieldFullKey(section.key, field.key, itemIndex);
    const value = E.getByPath(state, fullKey);
    const required = E.isFieldRequired(field, state, context);
    const readonly = !!field.readonly;

    const wrap = node("div", {
      className: "field",
      "data-field-key": fullKey,
      "data-span": field.type === "boolean" ? "full" : undefined,
    });
    wrap.appendChild(
      node("div", { className: "field-label-row" }, [
        node("label", { className: "field-label", for: fullKey, text: field.label }),
        required ? node("span", { className: "required-pill", text: "Required" }) : null,
      ])
    );

    let input = null;

    if (field.type === "text" || field.type === "numeric") {
      const kind = E.classifyInput(field);
      const isId = kind === "digits" && field.key.includes("id_number");
      const isAccount = field.key === "account_number";

      function syncInput(el) {
        const v = E.sanitizeInput(field, el.value);
        if (el.value !== v) el.value = v;
        return v;
      }

      input = node("input", {
        id: fullKey,
        name: fullKey,
        type: "text",
        inputmode:
          kind === "currency"
            ? "decimal"
            : kind === "digits"
            ? "numeric"
            : kind === "name"
            ? "text"
            : "text",
        maxlength: isId ? "11" : isAccount ? "16" : null,
        autocomplete: kind === "name" ? "name" : kind === "digits" ? "off" : "on",
        value: value != null ? String(value) : "",
        placeholder: field.placeholder || "",
        readonly: readonly ? "true" : null,
        className: readonly ? "is-readonly" : "",
        oninput: readonly ? null : (e) => onChange(fullKey, syncInput(e.target)),
        onblur: readonly
          ? null
          : (e) => {
              let v = syncInput(e.target);
              onChange(fullKey, v, { blur: true });
              if (kind === "currency") {
                const n = E.parseNumber(v);
                e.target.value = n != null ? String(n) : "";
              }
            },
      });
    } else if (field.type === "date") {
      input = node("input", {
        id: fullKey,
        name: fullKey,
        type: "date",
        value: value || "",
        readonly: readonly ? "true" : null,
        onchange: (e) => onChange(fullKey, e.target.value, { blur: true }),
      });
    } else if (field.type === "dropdown") {
      const opts = options(schema, field, state, context);
      input = node(
        "select",
        {
          id: fullKey,
          name: fullKey,
          onchange: (e) => onChange(fullKey, e.target.value),
        },
        [
          node("option", { value: "", text: "Select…" }),
          ...opts.map((o) =>
            node("option", {
              value: o.value,
              text: o.label,
              selected: String(value) === String(o.value) ? "true" : null,
            })
          ),
        ]
      );
    } else if (field.type === "radio") {
      const opts = options(schema, field, state, context);
      input = node(
        "div",
        { className: "radio-group", id: fullKey, "data-span": "full" },
        opts.map((o) =>
          node("label", { className: "radio-option" }, [
            node("input", {
              type: "radio",
              name: fullKey,
              value: o.value,
              checked: String(value) === String(o.value) ? "true" : null,
              onchange: () => onChange(fullKey, o.value),
            }),
            node("span", { text: o.label }),
          ])
        )
      );
    } else if (field.type === "boolean") {
      const checked = E.coerceBoolean(value);
      input = node("label", { className: "toggle-row", "data-span": "full", "data-field-key": fullKey }, [
        node("input", {
          id: fullKey,
          type: "checkbox",
          checked: checked ? "true" : null,
          onchange: (e) => onChange(fullKey, e.target.checked),
        }),
        node("span", { className: "toggle-text", text: field.label }),
      ]);
      wrap.innerHTML = "";
      wrap.appendChild(input);
      wrap.appendChild(node("div", { className: "field-error", "data-error-for": fullKey }));
      if (field.helperText) wrap.appendChild(node("div", { className: "helper-text", text: field.helperText }));
      return wrap;
    }

    if (input) wrap.appendChild(input);
    if (field.helperText) wrap.appendChild(node("div", { className: "helper-text", text: field.helperText }));
    wrap.appendChild(node("div", { className: "field-error", "data-error-for": fullKey }));
    return wrap;
  }

  function renderRepeater({ schema, section, state, onChange, handlers }) {
    const E = FuneralEngine;
    const items = E.getByPath(state, "dependants.items") || [];
    const max = section.maxItems ?? 29;

    const card = node("div", { className: "section-card" });
    card.appendChild(
      node("div", { className: "section-head" }, [
        node("div", { className: "section-title", text: section.title }),
        node("button", {
          type: "button",
          className: "btn-outline",
          disabled: items.length >= max ? "true" : null,
          onclick: handlers.onAdd,
          text: "+ Add dependant",
        }),
      ])
    );
    card.appendChild(node("p", { className: "section-desc", text: section.description || "" }));

    const list = node("div", { className: "repeater-list" });
    if (!items.length) {
      list.appendChild(
        node("div", { className: "empty-state" }, [
          node("div", { className: "empty-title", text: "No dependants added" }),
          node("div", { className: "empty-body", text: "Use the button above to add someone you want to cover." }),
        ])
      );
    }

    items.forEach((_, idx) => {
      const itemCard = node("div", { className: "repeater-card" });
      itemCard.appendChild(
        node("div", { className: "repeater-head" }, [
          node("div", { className: "repeater-title", text: `${section.itemLabel || "Item"} ${idx + 1}` }),
          node("button", {
            type: "button",
            className: "btn-danger",
            onclick: () => handlers.onRemove(idx),
            text: "Remove",
          }),
        ])
      );
      const body = node("div", { className: "section-body" });
      for (const field of section.fields || []) {
        const rendered = renderControl({
          schema,
          section,
          field,
          state,
          itemIndex: idx,
          onChange,
        });
        if (rendered) body.appendChild(rendered);
      }
      itemCard.appendChild(body);
      list.appendChild(itemCard);
    });

    card.appendChild(list);
    return card;
  }

  function renderSection(args) {
    const { schema, section, state, onChange, handlers } = args;
    if (section.type === "repeater") return renderRepeater({ schema, section, state, onChange, handlers });

    const card = node("div", { className: "section-card" });
    card.appendChild(node("div", { className: "section-title", text: section.title }));
    if (section.description) card.appendChild(node("p", { className: "section-desc", text: section.description }));

    const body = node("div", { className: "section-body" });
    for (const field of section.fields || []) {
      const rendered = renderControl({ schema, section, field, state, onChange });
      if (rendered) body.appendChild(rendered);
    }
    card.appendChild(body);
    return card;
  }

  function readFileAsBase64(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const result = String(reader.result || "");
        const base64 = result.includes(",") ? result.split(",")[1] : result;
        resolve(base64);
      };
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(file);
    });
  }

  function renderDocuments({ schema, state, applicationId, onChange, onFileQueued }) {
    const E = FuneralEngine;
    const allowed = E.ALLOWED_DOCUMENTS;

    const card = node("div", { className: "section-card" });
    card.appendChild(node("div", { className: "section-title", text: "Upload documents" }));
    card.appendChild(
      node("p", {
        className: "section-desc",
        text: `Accepted formats: ${allowed.label}. Files are saved on this device and sync when online.`,
      })
    );

    const list = node("div", { className: "doc-list" });
    (schema.documents || []).forEach((doc) => {
      const required = doc.requiredWhen ? E.evaluateCondition(doc.requiredWhen, state) : !!doc.required;
      const visible = doc.visibleWhen ? E.evaluateCondition(doc.visibleWhen, state) : required || true;
      if (!visible && !required) return;

      const fullKey = `documents.${doc.key}`;
      const stored = E.getByPath(state, fullKey);
      const syncBadge = stored?.syncState === "pending" ? " (saved offline)" : stored ? " (ready)" : "";
      const fileInputId = `${fullKey}__file`;

      list.appendChild(
        node("div", { className: "doc-row", id: fullKey, "data-field-key": fullKey }, [
          node("div", {}, [
            node("div", { className: "doc-label", text: doc.label + (required ? " *" : "") }),
            doc.helperText ? node("div", { className: "helper-text", text: doc.helperText }) : null,
            node("div", { className: "helper-text", text: allowed.label }),
            stored?.fileName
              ? node("div", { className: "doc-selected", text: `${stored.fileName}${syncBadge}` })
              : null,
          ]),
          node("input", {
            id: fileInputId,
            type: "file",
            accept: allowed.accept,
            "aria-describedby": `${fullKey}__error`,
            onchange: async (e) => {
              const file = e.target.files?.[0];
              clearFieldError(fullKey);
              if (!file) return;

              const err = E.validateDocumentFile(file);
              if (err) {
                markFieldError(fullKey, err);
                e.target.value = "";
                return;
              }

              const base64 = await readFileAsBase64(file);
              const meta = {
                fileName: file.name,
                size: file.size,
                mimeType: file.type || "application/octet-stream",
                extension: E.fileExtension(file.name),
                capturedAt: new Date().toISOString(),
                syncState: "pending",
                contentBase64: base64,
              };
              onChange(fullKey, meta);
              clearFieldError(fullKey);
              if (onFileQueued) {
                await onFileQueued({
                  applicationId,
                  docKey: doc.key,
                  fileName: file.name,
                  mimeType: meta.mimeType,
                  contentBase64: base64,
                });
              }
            },
          }),
          node("div", {
            className: "field-error",
            id: `${fullKey}__error`,
            "data-error-for": fullKey,
          }),
        ])
      );
    });

    card.appendChild(list);
    return card;
  }

  function renderTerms({ schema, state, onChange }) {
    const tc = schema.termsAndConditions;
    if (!tc) return null;
    const agreeKey = `terms.${tc.key}`;
    const card = node("div", { className: "section-card" });
    card.appendChild(node("div", { className: "section-title", text: tc.title }));
    card.appendChild(node("div", { className: "tc-body", text: tc.content }));
    card.appendChild(
      node("label", { className: "toggle-row", "data-field-key": agreeKey }, [
        node("input", {
          id: agreeKey,
          type: "checkbox",
          checked: E.coerceBoolean(FuneralEngine.getByPath(state, agreeKey)) ? "true" : null,
          onchange: (e) => onChange(agreeKey, e.target.checked),
        }),
        node("span", { className: "toggle-text", text: tc.agreementText }),
      ])
    );
    card.appendChild(node("div", { className: "field-error", "data-error-for": agreeKey }));
    return card;
  }

  function renderReviewSummary(schema, state) {
    const E = FuneralEngine;
    const rows = [];
    const plan = E.getByPath(state, "setup_plan.cover_plan");
    rows.push(["Cover plan", E.lookupLabel(schema, "cover_plan_options", plan) || "—"]);

    if (plan !== "dependants_only") {
      const self = E.parseNumber(E.getByPath(state, "setup_plan.self_cover_amount"));
      rows.push(["Your cover", self != null ? E.formatCurrencyNAD(self) : "—"]);
    }

    if (plan === "myself_and_dependants" || plan === "dependants_only") {
      const deps = E.getByPath(state, "dependants.items") || [];
      rows.push(["Dependants covered", String(deps.length)]);
    }

    rows.push(["Total premium", E.formatCurrencyNAD(E.getByPath(state, "review_quote.total_premium"))]);

    const card = node("div", { className: "section-card" });
    card.appendChild(node("div", { className: "section-title", text: "Review your application" }));
    const grid = node("div", { className: "summary-grid" });
    rows.forEach(([label, value]) => {
      grid.appendChild(
        node("div", { className: "summary-row" }, [
          node("div", { className: "summary-label", text: label }),
          node("div", { className: "summary-value", text: value }),
        ])
      );
    });
    card.appendChild(grid);
    return card;
  }

  function clearErrors(root) {
    if (!root) return;
    root.querySelectorAll("[data-error-for]").forEach((slot) => {
      slot.textContent = "";
      slot.removeAttribute("role");
    });
    root.querySelectorAll(".field--invalid, .doc-row--invalid, .toggle-row--invalid").forEach((el) => {
      el.classList.remove("field--invalid", "doc-row--invalid", "toggle-row--invalid");
    });
    root.querySelectorAll(".is-invalid").forEach((el) => {
      el.classList.remove("is-invalid");
      el.removeAttribute("aria-invalid");
    });
  }

  function clearFieldError(key) {
    const root = lastArgs?.mounts?.panel;
    if (!root) return;
    const slot = root.querySelector(`[data-error-for="${CSS.escape(key)}"]`);
    if (slot) slot.textContent = "";
    unmarkField(key);
  }

  function unmarkField(key) {
    const root = lastArgs?.mounts?.panel;
    if (!root) return;
    const target =
      root.querySelector(`#${CSS.escape(key)}`) ||
      root.querySelector(`[data-field-key="${CSS.escape(key)}"]`) ||
      root.querySelector(`#${CSS.escape(key)}`);
    const wrap =
      target?.closest(".field") ||
      target?.closest(".doc-row") ||
      root.querySelector(`[data-field-key="${CSS.escape(key)}"]`);
    wrap?.classList.remove("field--invalid", "doc-row--invalid");
    const input = root.querySelector(`#${CSS.escape(key)}`) || wrap?.querySelector("input, select");
    input?.classList.remove("is-invalid");
    input?.removeAttribute("aria-invalid");
  }

  function markFieldError(key, msg) {
    const root = lastArgs?.mounts?.panel;
    if (!root) return;
    const slot = root.querySelector(`[data-error-for="${CSS.escape(key)}"]`);
    if (slot) {
      slot.textContent = msg || "";
      slot.setAttribute("role", "alert");
    }

    const byId = root.querySelector(`#${CSS.escape(key)}`);
    const wrap =
      byId?.closest(".field") ||
      byId?.closest(".doc-row") ||
      byId?.closest("label")?.closest(".section-card") ||
      root.querySelector(`[data-field-key="${CSS.escape(key)}"]`) ||
      root.querySelector(`#${CSS.escape(key)}`);

    if (wrap?.classList.contains("field") || wrap?.classList.contains("doc-row")) {
      wrap.classList.add(wrap.classList.contains("doc-row") ? "doc-row--invalid" : "field--invalid");
    } else if (wrap) {
      wrap.classList.add("field--invalid");
    }

    const input =
      byId ||
      wrap?.querySelector(`#${CSS.escape(key)}`) ||
      wrap?.querySelector(`#${CSS.escape(key)}__file`) ||
      wrap?.querySelector("input, select, textarea");

    if (input) {
      input.classList.add("is-invalid");
      input.setAttribute("aria-invalid", "true");
    }

    if (key.startsWith("terms.")) {
      const toggle = root.querySelector(`#${CSS.escape(key)}`)?.closest(".toggle-row");
      toggle?.classList.add("toggle-row--invalid");
    }
  }

  function setError(root, key, msg) {
    markFieldError(key, msg);
  }

  function scrollToField(key) {
    const root = lastArgs?.mounts?.panel || document;
    const el =
      root.querySelector(`#${CSS.escape(key)}`) ||
      root.querySelector(`#${CSS.escape(key)}__file`) ||
      root.querySelector(`[data-field-key="${CSS.escape(key)}"]`);

    if (!el) return;

    el.scrollIntoView({ behavior: "smooth", block: "center" });
    const focusable = el.matches("input, select, textarea") ? el : el.querySelector("input, select, textarea");
    focusable?.focus?.({ preventScroll: true });
  }

  function validate(schema, state, root, opts = {}) {
    clearErrors(root);
    const E = FuneralEngine;
    let ok = true;
    let firstKey = null;
    let firstSectionIdx = -1;
    const sections = E.visibleSections(schema, state);
    const onlyKey = opts.step === 1 && opts.activeSection ? opts.activeSection.key : null;

    sections.forEach((section, sIdx) => {
      if (onlyKey && section.key !== onlyKey) return;

      if (section.type === "repeater") {
        const items = E.getByPath(state, "dependants.items") || [];
        items.forEach((_, idx) => {
          const ctx = { basePath: `dependants.items.${idx}` };
          for (const field of section.fields || []) {
            const fullKey = E.fieldFullKey(section.key, field.key, idx);
            const err = E.validateField(
              field,
              E.getByPath(state, fullKey),
              state,
              ctx,
              fullKey
            );
            if (err) {
              ok = false;
              setError(root, fullKey, err);
              if (!firstKey) {
                firstKey = fullKey;
                firstSectionIdx = sIdx;
              }
            }
          }
        });
      } else {
        for (const field of section.fields || []) {
          const fullKey = E.fieldFullKey(section.key, field.key);
          const err = E.validateField(
            field,
            E.getByPath(state, fullKey),
            state,
            undefined,
            fullKey
          );
          if (err) {
            ok = false;
            setError(root, fullKey, err);
            if (!firstKey) {
              firstKey = fullKey;
              firstSectionIdx = sIdx;
            }
          }
        }
      }
    });

    if (opts.step === 2) {
      (schema.documents || []).forEach((doc) => {
        const required = doc.requiredWhen
          ? E.evaluateCondition(doc.requiredWhen, state)
          : !!doc.required;
        const fullKey = `documents.${doc.key}`;
        const stored = E.getByPath(state, fullKey);

        if (required && !stored) {
          ok = false;
          setError(root, fullKey, "This document is required.");
          if (!firstKey) firstKey = fullKey;
        } else if (stored?.fileName) {
          const fakeFile = { name: stored.fileName, size: stored.size || 0, type: stored.mimeType || "" };
          const fmtErr = E.validateDocumentFile(fakeFile);
          if (fmtErr) {
            ok = false;
            setError(root, fullKey, fmtErr);
            if (!firstKey) firstKey = fullKey;
          }
        }
      });

      const agreeKey = `terms.${schema.termsAndConditions?.key}`;
      if (schema.termsAndConditions && !E.coerceBoolean(E.getByPath(state, agreeKey))) {
        ok = false;
        setError(root, agreeKey, "Please accept the terms and conditions.");
        if (!firstKey) firstKey = agreeKey;
      }

      const acceptKey = "review_quote.accept_tcs";
      if (!E.coerceBoolean(E.getByPath(state, acceptKey))) {
        ok = false;
        setError(root, acceptKey, "Please confirm the client can afford the quoted premiums.");
        if (!firstKey) firstKey = acceptKey;
      }
    }

    return { ok, firstKey, firstSectionIdx: firstSectionIdx >= 0 ? firstSectionIdx : findSectionIndex(sections, firstKey) };
  }

  function findSectionIndex(sections, key) {
    if (!key || key.startsWith("documents.") || key.startsWith("terms.")) return -1;
    if (key.startsWith("dependants.items")) {
      return sections.findIndex((s) => s.key === "dependants");
    }
    const sectionKey = key.split(".")[0];
    return sections.findIndex((s) => s.key === sectionKey);
  }

  function rerender() {
    if (!lastArgs) return apiRef;
    return render(lastArgs);
  }

  function getUiState() {
    return { wizardStep: ui.wizardStep, subStepIdx: ui.subStepIdx };
  }

  function restoreUiState(saved) {
    if (!saved) return;
    if (saved.wizardStep === 1 || saved.wizardStep === 2) ui.wizardStep = saved.wizardStep;
    if (Number.isInteger(saved.subStepIdx)) ui.subStepIdx = saved.subStepIdx;
  }

  function goWizardStep(n) {
    ui.wizardStep = n;
    if (lastArgs?.onUiChange) lastArgs.onUiChange(getUiState());
    return rerender();
  }

  function goSubStep(i) {
    ui.subStepIdx = i;
    if (lastArgs?.onUiChange) lastArgs.onUiChange(getUiState());
    window.scrollTo({ top: 0, behavior: "smooth" });
    return rerender();
  }

  function render(args) {
    lastArgs = args;
    const { schema, state, mounts, onChange, handlers, applicationId, onFileQueued } = args;
    const E = FuneralEngine;
    E.computeDerivedFields(schema, state);

    const sections = E.visibleSections(schema, state);
    if (ui.subStepIdx >= sections.length) ui.subStepIdx = Math.max(0, sections.length - 1);

    renderStepper(mounts.stepper, ui.wizardStep);
    renderMobileSubStep(mounts.subStepMobile, sections, ui.subStepIdx);

    mounts.panel.innerHTML = "";

    if (ui.wizardStep === 1) {
      mounts.subSteps.hidden = false;
      renderSubSteps(mounts.subSteps, sections, ui.subStepIdx, (i) => goSubStep(i));
      const active = sections[ui.subStepIdx];
      if (active) {
        mounts.panel.appendChild(
          renderSection({ schema, section: active, state, onChange, handlers })
        );
      }
    } else {
      mounts.subSteps.hidden = true;
      mounts.subSteps.innerHTML = "";
      mounts.panel.appendChild(renderReviewSummary(schema, state));
      mounts.panel.appendChild(
        renderDocuments({ schema, state, applicationId, onChange, onFileQueued })
      );
      const terms = renderTerms({ schema, state, onChange });
      if (terms) mounts.panel.appendChild(terms);
    }

    apiRef = {
      validate: (opts = {}) =>
        validate(schema, state, mounts.panel, {
          step: ui.wizardStep,
          activeSection: opts.allSections ? null : sections[ui.subStepIdx],
        }),
      getWizardStep: () => ui.wizardStep,
      getSubStepIdx: () => ui.subStepIdx,
      getSectionCount: () => sections.length,
      goWizardStep,
      goSubStep,
    };

    return apiRef;
  }

  return {
    render,
    getUiState,
    restoreUiState,
    goWizardStep,
    goSubStep,
    rerender,
    scrollToField,
    markFieldError,
    clearFieldError,
  };
})();

window.FuneralUI = FuneralUI;
