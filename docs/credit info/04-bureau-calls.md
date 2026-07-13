# Credit Check Worker — Bureau Calls

Four sequential calls, each depends on the previous. Two hosts (auth vs data).

**Hosts (staging):**
- Auth: `https://auth-stage.creditinfo.com.na`
- Data: `https://json-stage.creditinfo.com.na`

Production hosts/credentials come from config, not hard-coded. Never log credentials or the
Base64 PDF.

## Call 1 — Get Access Token
- `POST https://auth-stage.creditinfo.com.na/connect/token`
- Content-Type: `application/x-www-form-urlencoded`, no auth header.
- Body (form-urlencoded): `client_id`, `client_secret`, `scope`, `grant_type=client_credentials`.
- URL-encode any secret/scope containing reserved chars before sending.
- Read `access_token`, `expires_in` (valid 3600s).
- **Reuse the token across subjects in a batch** until near expiry. Do not fetch a new token
  per enquiry.

## Call 2 — Smart Search Individual
- `POST https://json-stage.creditinfo.com.na/api/5.53/search/smart/individual`
- Content-Type: `application/json`; header `Authorization: Bearer {access_token}` (one space).
- Body:
```json
{
  "consent": true,
  "inquiryReasonText": null,
  "inquiryReason": "CustomerInquiry",
  "parameters": {
    "idNumbersList": [ { "idNumberType": "NationalID", "idNumber": "{nationalId}" } ],
    "firstName": "{firstName}",
    "presentSurname": "{surname}",
    "gender": {genderNumber},
    "dateOfBirth": "{yyyy-MM-ddT00:00:00}",
    "mobilePhone": "{mobile}"
  },
  "timeOut": 5,
  "interactiveSearch": false
}
```
- Quoting: `gender` is a **number** (unquoted). `inquiryReasonText` is JSON null (unquoted).
  `dateOfBirth` is `yyyy-MM-ddT00:00:00` with **no trailing Z**. Everything else quoted.
- Read: `$.status` (call status, expect `Success`), `$.data.status` (subject outcome),
  `$.data.creditinfoId`, `$.data.individualRecords[0].subjectToken`, `$.data.referenceNumber`.
- **Check BOTH statuses.** Proceed to call 3 only if `$.status = Success` AND
  `$.data.status = SubjectFound`.
- **SubjectNotFound** (thin file): stop here. Write a `CreditCheck` row `Status = NotFound`
  (no ReportToken, no report rows, no PDF). This satisfies the 30-day window. Set the
  application `creditCheckStatus = NotFound`. Do not error.

## Call 3 — Get Custom Report
- `POST https://json-stage.creditinfo.com.na/api/5.53/reports/custom`
- Content-Type: `application/json`; Bearer auth.
- Body:
```json
{
  "subjectToken": "{subjectToken}",
  "timeout": 5,
  "sectionsList": [ "CreditinfoReportPlus" ],
  "idNumber": {creditinfoId},
  "idNumberType": "CreditinfoId",
  "inquiryReason": 36,
  "subjectType": "individual"
}
```
- Quoting: `subjectToken` is a quoted string. `idNumber` here is the **numeric CreditinfoId,
  unquoted**, paired with `idNumberType: "CreditinfoId"`. Pass it as a clean integer (no
  quotes, spaces, or thousands separators). Do not confuse this with the NationalID string in
  call 2.
- **Fallback**: if the report returns subject-not-found on CreditinfoId, retry **once** with
  the NationalID and `idNumberType: "NationalID"` before giving up.
- This is the large response. Extraction rules are in `05-extraction-and-persistence.md`.
- Read `reportToken` from `$.data.report.reportInfo.reportToken` for call 4.

## Call 4 — Get Report PDF
- `POST https://json-stage.creditinfo.com.na/api/5.53/reports/pdf`
- Content-Type: `application/json`; Bearer auth.
- Body: `{ "languageCode": "en-GB", "reportToken": "{reportToken}" }`.
- **The PDF is Base64-in-JSON, not raw bytes.** Read `$.data.report` (Base64 string),
  `$.data.token`, `$.data.requestStatus`.
- Decode Base64 to bytes and store in `CreditReportPdf` (see `01-data-model.md`). Confirm the
  Base64 starts with `JVBERi0`.
- **Non-fatal**: if call 4 fails but call 3 succeeded, still persist the structured report and
  mark the check `Valid` with a `pdfStatus = Missing` note. Do not discard a good report you
  already paid for because the archival PDF failed.

## Per-call config that must be right
- Host: auth host for call 1, data host for calls 2–4.
- Content-Type: form-urlencoded for call 1, JSON for calls 2–4.
- Bearer auth on calls 2, 3, 4 only. Never on call 1.
- Numeric-vs-string quoting exactly as above. Dates without Z.
