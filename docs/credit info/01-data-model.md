# Credit Check Worker — Data Model

## Table set and relationships
```
CreditCheck (user link + 30-day validity index)
   |  ReportToken (nullable FK, null on NotFound/Failed)
   v
CreditReport (header)  ---- ReportToken ---->  CreditReportPdf (BLOB)
   |
   +-- CreditContract
   +-- CreditPaymentCalendar
   +-- CreditPaymentIncident      (all keyed on ReportToken)
   +-- CreditJudgement
   +-- CreditDispute

ApplicationCreditCheck (join: which application used which check + consent stamp)
   |  CreditCheckId FK -> CreditCheck
   |  ApplicationId FK -> loan application
```
`ReportToken` (GUID from `$.data.report.reportInfo.reportToken`) is the join key across the
report tables. `CreditCheck` is the fast lookup for "is this user covered?".

## Key rules
- All dashboard-derived columns on `CreditReport` are **NULLABLE** (the bureau omits whole
  branches; see `05-extraction-and-persistence.md`).
- Amounts are `DECIMAL(18,2)`, always taken from `.value` (never `.localValue`).
- Bureau ISO timestamps are stored as text on the way in, then converted, to avoid Z/offset
  parse failures.
- The PDF is stored as a BLOB, keyed on `ReportToken`, so a reused check points at the same
  stored PDF with no re-fetch.
- Base64 PDF data must be kept out of all job logs and error payloads.

## CreditCheck (new — the validity index)
```sql
CREATE TABLE CreditCheck (
    CreditCheckId   INT IDENTITY(1,1) PRIMARY KEY,
    UserId          NVARCHAR(50)  NOT NULL,       -- NedAccess user
    NationalId      NVARCHAR(30)  NOT NULL,       -- normalised, subject key at bureau
    CreditinfoId    BIGINT        NULL,
    Status          NVARCHAR(20)  NOT NULL,       -- InProgress | Valid | NotFound | Failed
    ReportToken     NVARCHAR(50)  NULL,           -- FK -> CreditReport, null unless Valid
    FailureReason   NVARCHAR(400) NULL,
    CheckedUtc      DATETIME2     NOT NULL DEFAULT SYSUTCDATETIME(),
    ExpiresUtc      AS DATEADD(DAY, 30, CheckedUtc) PERSISTED,
    CreatedUtc      DATETIME2     NOT NULL DEFAULT SYSUTCDATETIME()
);
CREATE INDEX IX_CreditCheck_User_Checked ON CreditCheck (UserId, CheckedUtc DESC);
CREATE INDEX IX_CreditCheck_Status ON CreditCheck (Status);
```
Reuse query: most recent row for `UserId` with `Status IN ('Valid','NotFound')` and
`CheckedUtc >= DATEADD(DAY,-30,SYSUTCDATETIME())`.

## ApplicationCreditCheck (new — the join + consent)
```sql
CREATE TABLE ApplicationCreditCheck (
    Id              INT IDENTITY(1,1) PRIMARY KEY,
    ApplicationId   NVARCHAR(50)  NOT NULL,
    CreditCheckId   INT           NOT NULL,        -- FK -> CreditCheck
    ConsentGranted  BIT           NOT NULL,        -- consent on THIS application
    ConsentSource   NVARCHAR(30)  NULL,            -- user | agent_verbal
    LinkedUtc       DATETIME2     NOT NULL DEFAULT SYSUTCDATETIME(),
    CONSTRAINT FK_ACC_Check FOREIGN KEY (CreditCheckId) REFERENCES CreditCheck(CreditCheckId)
);
CREATE INDEX IX_ACC_Application ON ApplicationCreditCheck (ApplicationId);
```
Consent is recorded per application **even when the report is reused**.

## CreditReportPdf (new — BLOB store)
```sql
CREATE TABLE CreditReportPdf (
    Id              INT IDENTITY(1,1) PRIMARY KEY,
    ReportToken     NVARCHAR(50)  NOT NULL UNIQUE,  -- FK -> CreditReport
    FileName        NVARCHAR(200) NULL,             -- named by reportReferenceNumber
    ContentType     NVARCHAR(50)  NOT NULL DEFAULT 'application/pdf',
    PdfBytes        VARBINARY(MAX) NOT NULL,        -- decoded from Base64, not the Base64
    ByteSize        INT           NULL,
    CreatedUtc      DATETIME2     NOT NULL DEFAULT SYSUTCDATETIME()
);
```
Decode the Base64 to bytes before insert. Validate the Base64 starts with `JVBERi0`
(that is `%PDF-`). Store bytes, not the Base64 string. Mirror the existing document-BLOB
table where possible.

## CreditReport (header — from the bureau handoff)
```sql
CREATE TABLE CreditReport (
    ReportId                INT IDENTITY(1,1) PRIMARY KEY,
    ReportToken             NVARCHAR(50)  NOT NULL UNIQUE,
    ReportReference         NVARCHAR(50)  NULL,
    CreditinfoId            BIGINT        NULL,
    SubjectToken            NVARCHAR(100) NULL,
    RequestStatus           NVARCHAR(30)  NOT NULL,
    ReportCreatedUtc        DATETIME2     NULL,
    Subscriber              NVARCHAR(100) NULL,
    CipScore                DECIMAL(8,2)  NULL,
    CipGrade                NVARCHAR(10)  NULL,
    CipTrend                NVARCHAR(20)  NULL,
    PastDueAmount           DECIMAL(18,2) NULL,
    InstallmentAmount       DECIMAL(18,2) NULL,
    OutstandingAmount       DECIMAL(18,2) NULL,
    TotalOpenAmount         DECIMAL(18,2) NULL,
    WorstPastDueDaysCurrent INT           NULL,
    WorstPastDueDays12m     INT           NULL,
    OpenContracts           INT           NULL,
    ClosedContracts         INT           NULL,
    NumberOfJudgements      INT           NULL,
    JudgementsTotal         DECIMAL(18,2) NULL,
    PublicDefaults          INT           NULL,
    PublicDefaultsAmount    DECIMAL(18,2) NULL,
    ActiveContractDisputes  INT           NULL,
    CourtRegisteredDisputes INT           NULL,
    Inquiries1m             INT           NULL,
    Inquiries3m             INT           NULL,
    Inquiries6m             INT           NULL,
    Inquiries12m            INT           NULL,
    CreatedUtc              DATETIME2     NOT NULL DEFAULT SYSUTCDATETIME()
);
```

## Child tables (from the bureau handoff)
Each carries `ReportToken NVARCHAR(50) NOT NULL` (FK to `CreditReport(ReportToken)`, indexed)
plus its own IDENTITY PK. Populate each from its JSON sub-path (see
`05-extraction-and-persistence.md`):
- `CreditContract`         <- `$.data.report.contracts.contractList[]`
- `CreditPaymentCalendar`  <- `$.data.report.contractSummary.paymentCalendarList[]`
- `CreditPaymentIncident`  <- `$.data.report.paymentIncidentList.paymentIncidentList[]`
- `CreditJudgement`        <- `$.data.report.judgements.reportJudgementList[]`
- `CreditDispute`          <- `$.data.report.disputes.disputeList[]`

`CreditContract` core columns (map remaining fields from the JSON objects at that path):
`ArtificialCode, Subscriber, ContractCode, TypeOfContract, ContractSubtype, ContractStatus,
PhaseOfContract, PurposeOfFinancing, RoleOfClient, TotalAmount, CurrentBalance, PastDueAmount,
PastDueDays, InstallmentAmount, StartDate, DateOfLastPayment, AccountClosureDate, LastUpdate`.
Amount columns `DECIMAL(18,2)` from `.value`; date columns `DATE`/`DATETIME2`.

## Do NOT persist by default (memory + volume)
- `inquiries.inquiryList` (200+ rows; the 1/3/6/12m header counts replace it)
- `contracts[].calendarItemList` (per-contract monthly history; largest multiplier)
- `cip.recordList` (score history; current score already on the header)
Only materialise these if a specific requirement appears, and stream row-by-row if so.
