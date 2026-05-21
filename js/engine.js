const FuneralEngine = (() => {
  function getByPath(obj, path) {
    if (!path) return undefined;
    return String(path)
      .split(".")
      .reduce((acc, key) => (acc == null ? undefined : acc[key]), obj);
  }

  function setByPath(obj, path, value) {
    const parts = String(path).split(".");
    let cur = obj;
    for (let i = 0; i < parts.length - 1; i++) {
      const p = parts[i];
      if (cur[p] == null || typeof cur[p] !== "object") cur[p] = {};
      cur = cur[p];
    }
    cur[parts[parts.length - 1]] = value;
  }

  function parseNumber(raw) {
    if (raw == null || raw === "") return null;
    if (typeof raw === "number" && Number.isFinite(raw)) return raw;
    const cleaned = String(raw).replace(/[^\d.-]/g, "");
    const n = Number(cleaned);
    return Number.isFinite(n) ? n : null;
  }

  function ageFromIso(iso) {
    const m = String(iso).match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) return null;
    const birth = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    if (Number.isNaN(birth.getTime())) return null;
    const today = new Date();
    let age = today.getFullYear() - birth.getFullYear();
    const md = today.getMonth() - birth.getMonth();
    if (md < 0 || (md === 0 && today.getDate() < birth.getDate())) age--;
    return age;
  }

  function findFieldByKey(schema, fullKey) {
    const parts = String(fullKey).split(".");
    if (parts[0] === "dependants" && parts[1] === "items") {
      const section = schema.sections?.find((s) => s.key === "dependants");
      const fieldKey = parts.slice(3).join(".");
      return { section, field: section?.fields?.find((f) => f.key === fieldKey) };
    }
    const section = schema.sections?.find((s) => s.key === parts[0]);
    const field = section?.fields?.find((f) => f.key === parts[1]);
    return { section, field };
  }

  function isIdField(field) {
    return field && field.key.includes("id_number");
  }

  function isAccountNumberField(field) {
    return field && field.key === "account_number";
  }

  function isNameField(field) {
    if (!field) return false;
    return (
      /(^|_)(first_name|surname|last_name|account_holder)$/.test(field.key) ||
      field.key === "previous_insurer_name"
    );
  }

  function coerceBoolean(value) {
    return value === true || value === "true";
  }

  function classifyInput(field) {
    if (!field) return "text";
    if (field.type === "numeric" || field.format === "currency") return "currency";
    if (isIdField(field) || isAccountNumberField(field)) return "digits";
    if (isNameField(field)) return "name";
    if (field.key === "previous_policy_number") return "alphanumeric";
    return "text";
  }

  const ALLOWED_DOCUMENTS = {
    extensions: [".pdf", ".doc", ".docx"],
    mimeTypes: [
      "application/pdf",
      "application/msword",
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    ],
    maxBytes: 10 * 1024 * 1024,
    accept: ".pdf,.doc,.docx,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    label: "PDF, DOC, or DOCX (max 10 MB)",
  };

  function fileExtension(name) {
    const parts = String(name || "").toLowerCase().split(".");
    return parts.length > 1 ? `.${parts.pop()}` : "";
  }

  function validateDocumentFile(file) {
    if (!file) return "Please select a document.";
    const ext = fileExtension(file.name);
    if (!ALLOWED_DOCUMENTS.extensions.includes(ext)) {
      return "Only PDF, DOC, and DOCX files are allowed.";
    }
    if (file.type && !ALLOWED_DOCUMENTS.mimeTypes.includes(file.type)) {
      return "This file type is not supported. Use PDF, DOC, or DOCX.";
    }
    if (file.size > ALLOWED_DOCUMENTS.maxBytes) {
      return "File must be 10 MB or smaller.";
    }
    return null;
  }

  function sanitizeInput(field, raw) {
    const kind = classifyInput(field);
    let value = String(raw ?? "");

    switch (kind) {
      case "digits":
        value = value.replace(/\D/g, "");
        value = value.slice(0, isIdField(field) ? 11 : 16);
        break;
      case "currency":
        value = value.replace(/[^\d\s,.-]/g, "");
        break;
      case "name":
        value = value.replace(/[^A-Za-zÀ-ÖØ-öø-ÿ'-\s]/g, "").replace(/\s{2,}/g, " ");
        break;
      case "alphanumeric":
        value = value.replace(/[^A-Za-z0-9\-/\s]/g, "");
        break;
      default:
        value = value.replace(/[^\w\s\-'.,&()/]/g, "");
        break;
    }

    return value;
  }

  function normalizeInput(fullKey, raw, schema) {
    const { field } = findFieldByKey(schema, fullKey);
    if (!field) return typeof raw === "boolean" ? raw : raw;
    if (field.type === "boolean") return coerceBoolean(raw);
    return sanitizeInput(field, raw);
  }

  function normalizeOnBlur(fullKey, raw, schema) {
    const { field } = findFieldByKey(schema, fullKey);
    if (!field) return typeof raw === "boolean" ? raw : raw;
    if (field.type === "boolean") return coerceBoolean(raw);

    if (field.type === "numeric" || field.format === "currency") {
      const n = parseNumber(raw);
      return n == null ? "" : n;
    }

    if (classifyInput(field) === "digits") {
      return sanitizeInput(field, raw);
    }

    if (typeof raw === "string") return raw.trim();

    return raw;
  }

  function formatCurrencyNAD(amount) {
    const n = parseNumber(amount);
    if (n == null) return "—";
    return `N$ ${n.toLocaleString("en-NA", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  }

  function evaluateCondition(condition, state, context) {
    if (!condition) return true;
    const list = condition.all || condition.any || [];
    const modeAll = !!condition.all;
    if (!list.length) return true;

    const results = list.map((rule) => {
      let fieldKey = rule.fieldKey;
      if (context?.basePath && fieldKey && !fieldKey.includes(".")) {
        fieldKey = `${context.basePath}.${fieldKey}`;
      }
      const actual = getByPath(state, fieldKey);
      const expected = rule.value;
      switch (rule.operator) {
        case "eq":
          if (typeof expected === "boolean") return coerceBoolean(actual) === expected;
          return actual === expected;
        case "neq":
          if (typeof expected === "boolean") return coerceBoolean(actual) !== expected;
          return actual !== expected;
        default:
          return actual === expected;
      }
    });

    return modeAll ? results.every(Boolean) : results.some(Boolean);
  }

  function isFieldVisible(field, state, context) {
    return evaluateCondition(field.visibleWhen, state, context) !== false;
  }

  function isFieldRequired(field, state, context) {
    if (field.required === true) return true;
    if (field.requiredWhen) return evaluateCondition(field.requiredWhen, state, context);
    return false;
  }

  function fieldFullKey(sectionKey, fieldKey, itemIndex) {
    if (Number.isInteger(itemIndex)) return `${sectionKey}.items.${itemIndex}.${fieldKey}`;
    return `${sectionKey}.${fieldKey}`;
  }

  function lookupLabel(schema, category, value) {
    if (value == null || value === "") return "";
    const cat = schema.optionsCategories?.[category];
    if (Array.isArray(cat)) {
      const hit = cat.find((o) => String(o.value) === String(value));
      return hit ? hit.label : String(value);
    }
    return String(value);
  }

  function resolveOptions(schema, field, state, context) {
    if (!field.optionsCategory) return [];
    const cat = schema.optionsCategories?.[field.optionsCategory];
    if (!cat) return [];
    if (Array.isArray(cat)) return cat.slice();

    const dependsOn = field.dependsOn;
    const depKey = dependsOn?.includes(".")
      ? dependsOn
      : context?.basePath
      ? `${context.basePath}.${dependsOn}`
      : dependsOn;
    const parent = depKey ? getByPath(state, depKey) : null;
    return (cat[parent] || cat.other || []).slice();
  }

  function validateField(field, value, state, context, fullKey) {
    if (field.userside === false) return null;
    if (!isFieldVisible(field, state, context)) return null;

    const required = isFieldRequired(field, state, context);
    const empty =
      value == null ||
      value === "" ||
      (field.type === "boolean" && !coerceBoolean(value));

    if (required && empty) return "This field is required.";
    if (empty) return null;

    if (field.type === "numeric" || field.format === "currency") {
      const n = parseNumber(value);
      if (n == null) return "Enter numbers only.";
      if (field.min != null && n < field.min) return `Minimum is N$ ${field.min.toLocaleString()}.`;
      if (field.max != null && n > field.max) return `Maximum is N$ ${field.max.toLocaleString()}.`;
    }

    if (field.type === "text" && !isNameField(field) && !isIdField(field) && !isAccountNumberField(field)) {
      if (field.key === "previous_policy_number") {
        if (!/^[A-Za-z0-9\-/\s]{2,}$/.test(String(value).trim())) {
          return "Enter a valid policy number (letters and numbers only).";
        }
      }
    }

    if (isNameField(field)) {
      const trimmed = String(value).trim();
      if (!/^[A-Za-zÀ-ÖØ-öø-ÿ'-\s]{2,}$/.test(trimmed)) {
        return "Enter letters only (minimum 2 characters).";
      }
    }

    if (isAccountNumberField(field)) {
      if (!/^\d{6,16}$/.test(String(value))) return "Enter a valid account number (6–16 digits).";
    }

    if (field.type === "date") {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value))) return "Enter a valid date (YYYY-MM-DD).";
      const age = ageFromIso(value);
      if (age == null) return "Enter a valid date.";

      if (field.key === "date_of_birth" && fullKey?.startsWith("setup_plan.")) {
        if (age < 18 || age > 75) return "Must be between 18 and 75 years old.";
      }

      if (field.key.includes("beneficiary") && field.key.includes("date_of_birth") && age < 18) {
        return "Beneficiary must be 18 years or older.";
      }

      if (field.key === "date_of_birth" && fullKey?.includes("dependants.items") && age < 0) {
        return "Enter a valid date of birth.";
      }
    }

    if (field.key.includes("id_number")) {
      if (!/^\d{11}$/.test(String(value))) return "ID number must be exactly 11 digits.";
    }

    if (field.validation?.pattern) {
      const re = new RegExp(field.validation.pattern);
      if (!re.test(String(value))) return field.validation.message || "Invalid format.";
    }

    return null;
  }

  function estimatePremium(data) {
    const plan = getByPath(data, "setup_plan.cover_plan");
    let monthly = 0;
    const rate = 0.0042;

    const selfCover = parseNumber(getByPath(data, "setup_plan.self_cover_amount")) || 0;
    if (plan === "myself" || plan === "myself_and_dependants") {
      monthly += selfCover * rate;
    }

    const dependants = getByPath(data, "dependants.items") || [];
    for (const dep of dependants) {
      monthly += (parseNumber(dep.cover_amount) || 0) * rate;
    }

    const benefits = getByPath(data, "optional_benefits") || {};
    if (coerceBoolean(benefits.main_family_supporter)) {
      monthly += (parseNumber(benefits.main_family_supporter_amount) || 500) * 0.12;
    }
    if (coerceBoolean(benefits.main_premium_waiver)) {
      monthly += benefits.main_premium_waiver_period === "24_months" ? 85 : 55;
    }
    if (coerceBoolean(benefits.main_cashback)) monthly += 35;

    monthly *= 0.9;
    return Math.max(Math.round(monthly * 100) / 100, 0);
  }

  function computeDerivedFields(schema, data) {
    const plan = getByPath(data, "setup_plan.cover_plan");
    setByPath(data, "review_quote.plan_label", lookupLabel(schema, "cover_plan_options", plan));

    const selfCover = getByPath(data, "setup_plan.self_cover_amount");
    if (selfCover != null && selfCover !== "") {
      setByPath(data, "review_quote.self_cover_amount_view", selfCover);
    }

    const depItems = getByPath(data, "dependants.items") || [];
    setByPath(data, "review_quote.dependants_count_view", String(depItems.length));

    setByPath(data, "review_quote.total_premium", estimatePremium(data));

    for (const section of schema.sections || []) {
      if (section.type === "repeater") continue;
      for (const field of section.fields || []) {
        if (field.prefillFrom) {
          const src = getByPath(data, field.prefillFrom);
          const dest = fieldFullKey(section.key, field.key);
          if (field.readonly) {
            if (field.key === "plan_label") {
              setByPath(data, dest, lookupLabel(schema, "cover_plan_options", src));
            } else {
              setByPath(data, dest, src);
            }
          }
        }
      }
    }
  }

  function visibleSections(schema, data) {
    return (schema.sections || []).filter((section) => {
      if (section.visibleWhen && !evaluateCondition(section.visibleWhen, data)) return false;
      if (section.type === "repeater") return true;
      const fields = (section.fields || []).filter((f) => f.userside !== false);
      if (!fields.length) return false;
      return fields.some((f) => f.type === "info" || isFieldVisible(f, data));
    });
  }

  return {
    getByPath,
    setByPath,
    parseNumber,
    formatCurrencyNAD,
    ageFromIso,
    evaluateCondition,
    isFieldVisible,
    isFieldRequired,
    fieldFullKey,
    lookupLabel,
    resolveOptions,
    normalizeInput,
    normalizeOnBlur,
    sanitizeInput,
    classifyInput,
    coerceBoolean,
    findFieldByKey,
    validateField,
    validateDocumentFile,
    ALLOWED_DOCUMENTS,
    fileExtension,
    computeDerivedFields,
    visibleSections,
  };
})();

window.FuneralEngine = FuneralEngine;
