(() => {
  const schema = window.FUNERAL_SCHEMA || {};
  const opts = schema.optionsCategories || {};

  const listView = document.getElementById("listView");
  const detailView = document.getElementById("detailView");
  const tableBody = document.getElementById("tableBody");
  const searchInput = document.getElementById("searchInput");
  const statTotal = document.getElementById("statTotal");
  const statSubmitted = document.getElementById("statSubmitted");
  const statPremium = document.getElementById("statPremium");
  const detailMount = document.getElementById("detailMount");
  const backToListBtn = document.getElementById("backToListBtn");

  let allRows = [];

  function refId(id) {
    const digits = String(id || "").replace(/\D/g, "");
    return digits.slice(-6).padStart(6, "0") || id?.slice(0, 8) || "—";
  }

  function fmtDate(iso) {
    if (!iso) return "—";
    return new Date(iso).toLocaleString("en-NA", {
      dateStyle: "medium",
      timeStyle: "short",
    });
  }

  function fmtCurrency(val) {
    if (val == null || val === "") return "—";
    const n = Number(String(val).replace(/[^\d.-]/g, ""));
    if (!Number.isFinite(n)) return String(val);
    return `N$ ${n.toLocaleString("en-NA", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  }

  function label(category, value) {
    if (value == null || value === "") return "—";
    const cat = opts[category];
    if (Array.isArray(cat)) {
      const hit = cat.find((o) => String(o.value) === String(value));
      return hit ? hit.label : String(value);
    }
    if (cat && typeof cat === "object") {
      for (const list of Object.values(cat)) {
        if (Array.isArray(list)) {
          const hit = list.find((o) => String(o.value) === String(value));
          if (hit) return hit.label;
        }
      }
    }
    return String(value);
  }

  function fmtValue(field, value) {
    if (value == null || value === "") return "—";
    if (field.type === "boolean") return value === true ? "Yes" : "No";
    if (field.format === "currency" || field.type === "numeric") return fmtCurrency(value);
    if (field.type === "dropdown" || field.type === "radio") {
      return label(field.optionsCategory, value);
    }
    if (field.type === "date") {
      const d = new Date(value);
      return Number.isNaN(d.getTime()) ? String(value) : d.toLocaleDateString("en-NA");
    }
    return String(value);
  }

  function badgeClass(state) {
    const s = String(state || "").toLowerCase();
    if (s === "submitted") return "sub-badge--submitted";
    if (s === "completed") return "sub-badge--completed";
    if (s === "cancelled") return "sub-badge--cancelled";
    return "sub-badge--application";
  }

  function getByPath(obj, path) {
    return String(path)
      .split(".")
      .reduce((acc, k) => (acc == null ? undefined : acc[k]), obj);
  }

  function isVisible(field, data, basePath) {
    if (!field.visibleWhen) return true;
    const cond = field.visibleWhen.all || field.visibleWhen.any || [];
    const modeAll = !!field.visibleWhen.all;
    const results = cond.map((rule) => {
      let key = rule.fieldKey;
      if (basePath && key && !key.includes(".")) key = `${basePath}.${key}`;
      return getByPath(data, key) === rule.value;
    });
    return modeAll ? results.every(Boolean) : results.some(Boolean);
  }

  function renderDlRows(fields, data, basePath) {
    const rows = [];
    for (const field of fields) {
      if (field.userside === false || field.type === "info") continue;
      if (!isVisible(field, data, basePath)) continue;
      const key = basePath ? `${basePath}.${field.key}` : `${fields._sectionKey}.${field.key}`;
      const val = basePath ? getByPath(data, key) : getByPath(data, key.replace("undefined.", ""));
      const actualKey = basePath ? `${basePath}.${field.key}` : `${fields._sectionKey}.${field.key}`;
      const actualVal = getByPath(data, actualKey);
      rows.push({ label: field.label, value: fmtValue(field, actualVal) });
    }
    return rows;
  }

  function renderSection(section, data) {
    const sectionEl = document.createElement("section");
    sectionEl.className = "sub-section";
    sectionEl.innerHTML = `
      <div class="sub-section-head">
        <h3 class="sub-section-title">${section.title}</h3>
        ${section.description ? `<p class="sub-section-desc">${section.description}</p>` : ""}
      </div>
    `;

    if (section.type === "repeater") {
      const items = getByPath(data, "dependants.items") || [];
      if (!items.length) {
        sectionEl.innerHTML += `<div class="sub-empty" style="padding:20px">No dependants recorded</div>`;
        return sectionEl;
      }
      const table = document.createElement("div");
      table.style.overflowX = "auto";
      table.innerHTML = `
        <table class="sub-dep-table">
          <thead>
            <tr>
              <th>Name</th>
              <th>ID Number</th>
              <th>Relationship</th>
              <th>Cover</th>
            </tr>
          </thead>
          <tbody>
            ${items
              .map(
                (d) => `
              <tr>
                <td><strong>${[d.first_name, d.surname].filter(Boolean).join(" ") || "—"}</strong></td>
                <td>${d.id_number || "—"}</td>
                <td>${label("relationship_options", d.relationship_to_you)}</td>
                <td>${fmtCurrency(d.cover_amount)}</td>
              </tr>`
              )
              .join("")}
          </tbody>
        </table>
      `;
      sectionEl.appendChild(table);
      return sectionEl;
    }

    const fields = (section.fields || []).slice();
    fields._sectionKey = section.key;
    const rows = [];
    for (const field of section.fields || []) {
      if (field.userside === false || field.type === "info") continue;
      if (!isVisible(field, data)) continue;
      const val = getByPath(data, `${section.key}.${field.key}`);
      rows.push({ label: field.label, value: fmtValue(field, val) });
    }

    if (!rows.length) return null;

    const dl = document.createElement("dl");
    dl.className = "sub-dl";
    rows.forEach((row) => {
      const wrap = document.createElement("div");
      wrap.className = "sub-dl-row";
      wrap.innerHTML = `<dt>${row.label}</dt><dd>${row.value}</dd>`;
      dl.appendChild(wrap);
    });
    sectionEl.appendChild(dl);
    return sectionEl;
  }

  function renderDocuments(data) {
    const docs = schema.documents || [];
    const stored = data.documents || {};
    const section = document.createElement("section");
    section.className = "sub-section";
    section.innerHTML = `<div class="sub-section-head"><h3 class="sub-section-title">Uploaded documents</h3></div>`;

    const ul = document.createElement("ul");
    ul.className = "sub-doc-list";

    let any = false;
    docs.forEach((doc) => {
      const file = stored[doc.key];
      if (!file) return;
      any = true;
      const li = document.createElement("li");
      li.className = "sub-doc-item";
      li.innerHTML = `
        <div>
          <div class="sub-doc-name">${doc.label}</div>
          <div class="sub-doc-file">${file.fileName || "Attached"} · ${file.size ? Math.round(file.size / 1024) + " KB" : "—"}</div>
        </div>
        <span class="sub-badge sub-badge--submitted">Saved</span>
      `;
      ul.appendChild(li);
    });

    if (!any) {
      section.innerHTML += `<div class="sub-empty" style="padding:20px">No documents attached</div>`;
    } else {
      section.appendChild(ul);
    }
    return section;
  }

  function renderTerms(data) {
    const tc = schema.termsAndConditions;
    if (!tc) return null;
    const agreed = getByPath(data, `terms.${tc.key}`) === true;
    const section = document.createElement("section");
    section.className = "sub-section";
    section.innerHTML = `
      <div class="sub-section-head">
        <h3 class="sub-section-title">${tc.title}</h3>
      </div>
      <dl class="sub-dl">
        <div class="sub-dl-row">
          <dt>Agreement</dt>
          <dd>${agreed ? "Accepted" : "Not accepted"}</dd>
        </div>
      </dl>
    `;
    return section;
  }

  async function showDetail(id) {
    listView.classList.add("sub-hidden");
    detailView.classList.remove("sub-hidden");
    detailMount.innerHTML = `<div class="sub-loading">Loading application…</div>`;

    try {
      const res = await fetch(`/api/submissions/${encodeURIComponent(id)}`);
      if (!res.ok) throw new Error("Not found");
      const row = await res.json();
      const payload = row.payload || {};
      const data = payload.data || {};
      const summary = {
        cover_plan: data.setup_plan?.cover_plan,
        premium: data.review_quote?.total_premium,
        dependants: (data.dependants?.items || []).length,
        account_holder: data.payment?.account_holder,
      };

      detailMount.innerHTML = "";

      const header = document.createElement("div");
      header.className = "sub-detail-header";
      header.innerHTML = `
        <div>
          <h1 class="sub-title">Application #${refId(row.id)}</h1>
          <div class="sub-detail-meta">
            <span class="sub-badge ${badgeClass(row.workflow_state)}">${row.workflow_state}</span>
            <span class="sub-chip">Synced <strong>${fmtDate(row.synced_at)}</strong></span>
            <span class="sub-chip">Created <strong>${fmtDate(row.created_at)}</strong></span>
          </div>
        </div>
      `;
      detailMount.appendChild(header);

      const metrics = document.createElement("div");
      metrics.className = "sub-metrics";
      metrics.innerHTML = `
        <div class="sub-metric">
          <div class="sub-metric-label">Cover plan</div>
          <div class="sub-metric-value">${label("cover_plan_options", summary.cover_plan)}</div>
        </div>
        <div class="sub-metric">
          <div class="sub-metric-label">Total premium</div>
          <div class="sub-metric-value">${fmtCurrency(summary.premium)}</div>
        </div>
        <div class="sub-metric">
          <div class="sub-metric-label">Dependants</div>
          <div class="sub-metric-value">${summary.dependants}</div>
        </div>
        <div class="sub-metric">
          <div class="sub-metric-label">Account holder</div>
          <div class="sub-metric-value" style="font-size:1rem">${summary.account_holder || "—"}</div>
        </div>
      `;
      detailMount.appendChild(metrics);

      const sectionsWrap = document.createElement("div");
      sectionsWrap.className = "sub-sections";

      (schema.sections || []).forEach((section) => {
        if (section.visibleWhen && !isVisible({ visibleWhen: section.visibleWhen }, data)) return;
        const node = renderSection(section, data);
        if (node) sectionsWrap.appendChild(node);
      });

      sectionsWrap.appendChild(renderDocuments(data));
      const terms = renderTerms(data);
      if (terms) sectionsWrap.appendChild(terms);

      detailMount.appendChild(sectionsWrap);
      history.replaceState({}, "", `?id=${encodeURIComponent(id)}`);
    } catch (err) {
      detailMount.innerHTML = `<div class="sub-empty"><div class="sub-empty-title">Could not load application</div>${err.message}</div>`;
    }
  }

  function showList() {
    detailView.classList.add("sub-hidden");
    listView.classList.remove("sub-hidden");
    history.replaceState({}, "", "submissions.html");
  }

  function renderTable(rows) {
    if (!rows.length) {
      tableBody.innerHTML = `<tr><td colspan="6"><div class="sub-empty"><div class="sub-empty-title">No submissions yet</div>Complete and submit an application from the form to see it here.</div></td></tr>`;
      return;
    }

    tableBody.innerHTML = rows
      .map(
        (row) => `
      <tr data-id="${row.id}">
        <td><span class="sub-ref">#${refId(row.id)}</span></td>
        <td>
          <div>${label("cover_plan_options", row.summary?.cover_plan)}</div>
          <div class="sub-muted">${row.summary?.account_holder || "—"}</div>
        </td>
        <td><strong>${fmtCurrency(row.summary?.total_premium)}</strong></td>
        <td>${row.summary?.dependants_count ?? 0}</td>
        <td><span class="sub-badge ${badgeClass(row.workflow_state)}">${row.workflow_state}</span></td>
        <td>
          <div>${fmtDate(row.synced_at)}</div>
          <button type="button" class="sub-btn-view" data-view="${row.id}">View</button>
        </td>
      </tr>`
      )
      .join("");
  }

  function filterRows(query) {
    const q = query.trim().toLowerCase();
    if (!q) return allRows;
    return allRows.filter((row) => {
      const hay = [
        row.id,
        refId(row.id),
        row.summary?.account_holder,
        label("cover_plan_options", row.summary?.cover_plan),
        row.workflow_state,
      ]
        .join(" ")
        .toLowerCase();
      return hay.includes(q);
    });
  }

  async function loadList() {
    tableBody.innerHTML = `<tr><td colspan="6" class="sub-loading">Loading submissions…</td></tr>`;
    try {
      const [listRes, statsRes] = await Promise.all([
        fetch("/api/submissions"),
        fetch("/api/submissions/stats").catch(() => null),
      ]);
      allRows = await listRes.json();
      renderTable(filterRows(searchInput?.value || ""));

      if (statsRes?.ok) {
        const stats = await statsRes.json();
        statTotal.textContent = stats.total ?? allRows.length;
        const submitted = (stats.by_state || []).find((s) => s.workflow_state === "SUBMITTED");
        statSubmitted.textContent = submitted?.count ?? "0";
      } else {
        statTotal.textContent = allRows.length;
        statSubmitted.textContent = allRows.filter((r) => r.workflow_state === "SUBMITTED").length;
      }

      const premiums = allRows
        .map((r) => Number(r.summary?.total_premium))
        .filter((n) => Number.isFinite(n));
      statPremium.textContent =
        premiums.length > 0
          ? fmtCurrency(premiums.reduce((a, b) => a + b, 0) / premiums.length)
          : "—";
    } catch (_) {
      tableBody.innerHTML = `<tr><td colspan="6"><div class="sub-empty"><div class="sub-empty-title">Unable to connect</div>Start the server with <code>npm start</code> and refresh this page.</div></td></tr>`;
    }
  }

  tableBody?.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-view]");
    const row = e.target.closest("tr[data-id]");
    const id = btn?.dataset.view || row?.dataset.id;
    if (id) showDetail(id);
  });

  searchInput?.addEventListener("input", () => {
    renderTable(filterRows(searchInput.value));
  });

  backToListBtn?.addEventListener("click", showList);

  loadList().then(() => {
    const params = new URLSearchParams(location.search);
    const id = params.get("id");
    if (id) showDetail(id);
  });
})();
