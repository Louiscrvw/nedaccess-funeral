# Credit Check Worker — Extraction and Persistence

Applies to the Call 3 custom-report response. This is where data correctness is won or lost.

## Dual extraction
The report has two kinds of data, handled differently in the same step.

### Scalars -> CreditReport header (by path)
| Column | Type | Path |
|---|---|---|
| RequestStatus | Text | `$.data.requestStatus` |
| CipScore | Number | `$.data.report.dashboard.cip.score` |
| CipGrade | Text | `$.data.report.dashboard.cip.grade` |
| CipTrend | Text | `$.data.report.dashboard.cip.trend` |
| Inquiries12m | Number | `$.data.report.dashboard.inquiries.inquiriesForLast12Months` |
| PastDueAmount | Number | `$.data.report.dashboard.paymentsProfile.pastDueAmountSum.value` |
| WorstPastDueDays12m | Number | `$.data.report.dashboard.paymentsProfile.worstPastDueDaysForLast12Months` |
| OutstandingAmount | Number | `$.data.report.dashboard.paymentsProfile.outstandingAmountSum.value` |
| TotalOpenAmount | Number | `$.data.report.dashboard.paymentsProfile.totalAmountSumOpen.value` |
| OpenContracts | Number | `$.data.report.dashboard.paymentsProfile.openContracts` |
| ClosedContracts | Number | `$.data.report.dashboard.paymentsProfile.closedContracts` |
| WorstPastDueDaysCurrent | Number | `$.data.report.dashboard.paymentsProfile.worstPastDueDaysCurrent` |
| InstallmentAmount | Number | `$.data.report.dashboard.paymentsProfile.installmentAmountSum.value` |
| ActiveContractDisputes | Number | `$.data.report.dashboard.disputes.activeContractDisputes` |
| CourtRegisteredDisputes | Number | `$.data.report.dashboard.disputes.numberOfCourtRegisteredDisputes` |
| NumberOfJudgements | Number | `$.data.report.dashboard.economicData.numberOfJudgements` |
| JudgementsTotal | Number | `$.data.report.dashboard.economicData.totalAmountOfJudgements.value` |
| PublicDefaults | Number | `$.data.report.dashboard.paymentIncidents.publicDefaults` |
| PublicDefaultsAmount | Number | `$.data.report.dashboard.paymentIncidents.publicDefaultsTotalAmount.value` |
| ReportToken | Text | `$.data.report.reportInfo.reportToken` |
| ReportReference | Text | `$.data.report.reportInfo.reportReferenceNumber` |
| Inquiries1m | Number | `$.data.report.inquiries.summary.numberOfInquiriesLast1Month` |
| Inquiries3m | Number | `$.data.report.inquiries.summary.numberOfInquiriesLast3Months` |
| Inquiries6m | Number | `$.data.report.inquiries.summary.numberOfInquiriesLast6Months` |

### Collections -> child tables (each from its own sub-path)
Deserialise each array on its own into a small bounded collection. Do NOT load the whole report
into one structure.
- `CreditContract`        <- `$.data.report.contracts.contractList`
- `CreditPaymentCalendar` <- `$.data.report.contractSummary.paymentCalendarList`
- `CreditPaymentIncident` <- `$.data.report.paymentIncidentList.paymentIncidentList`
- `CreditJudgement`       <- `$.data.report.judgements.reportJudgementList`
- `CreditDispute`         <- `$.data.report.disputes.disputeList`

### Never load by default (memory)
`inquiries.inquiryList`, `contracts[].calendarItemList`, `cip.recordList`. One observed subject
had 66 contracts + ~210 inquiries; loading everything is what crashes the runtime.

## Critical correctness rules (learned the hard way)
1. **Always use `.value`, never `.localValue`.** Some summary nodes have `localValue: 0.0`
   while `value` holds the real figure.
2. **Missing branches return empty, not zero, and empty must not overwrite.** The bureau omits
   whole branches when a subject has no data:
   - `economicData` (judgement totals) is absent when there are no judgements. Both the
     dashboard and `judgements` blocks disappear.
   - Several `paymentsProfile` amount keys are absent on thin files.
   Guard **per field**, not "if paymentsProfile exists then all children exist".
3. **Initialise/clear every optional output at the top of each run.** Because empty does not
   overwrite, a stale value from a previous subject would persist. Clear to NULL/0 before
   extraction, then apply empty-to-NULL-or-zero after.
4. **Arrays are variable length (0 to several).** Always loop; never assume exactly one row.
5. **Two identifiers share the name `idNumber`.** NationalID (quoted string) in the search;
   numeric CreditinfoId (unquoted) in the report. Do not cross them.

## Persistence
- One **transaction per enquiry**: insert `CreditReport` header, then each child collection,
  then the `CreditReportPdf` BLOB, then flip the `CreditCheck` row to `Valid` and write the
  `ApplicationCreditCheck` link. Commit; roll back on any failure so no half-written report.
- **Parameterised inserts only** (`@param`). Names carry apostrophes, dispute comments are free
  text, and concatenation is an injection risk. Binding also handles NULLs cleanly.
- **Empty -> NULL or zero** decided once before insert.
- Recommended production pattern: one stored procedure taking the header scalars plus child
  collections as table-valued parameters, doing the whole write server-side in one transaction.

## Log hygiene
Disable/avoid logging on the raw JSON response, the Base64 PDF, and large collections. Keep the
Base64 out of Bull's failed-job record (which is kept via `removeOnFail: false`). Validate the
saved PDF is tens-to-hundreds of KB.
