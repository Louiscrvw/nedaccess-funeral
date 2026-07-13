import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Credit Check Worker — data model.
 * See docs/credit info/01-data-model.md for the full spec. Table/column names are
 * kept as PascalCase to match that spec's exact DDL 1:1 (new, self-contained subsystem);
 * the one integration point into the existing snake_case schema is the
 * `applications.credit_check_status` column added at the bottom of this migration.
 *
 * FKs into existing tables use BIGINT (users.id / applications.id are BIGINT here),
 * not the generic NVARCHAR(50) shown in the spec's illustrative DDL.
 */
export class CreateCreditCheckTables20260709100000 implements MigrationInterface {
  name = 'CreateCreditCheckTables20260709100000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // ---- CreditReport (header) ----------------------------------------------------
    await queryRunner.query(`
      IF NOT EXISTS (SELECT 1 FROM sysobjects WHERE name='CreditReport' AND xtype='U')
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
      )
    `);

    // ---- CreditReportPdf (BLOB, keyed on ReportToken) ------------------------------
    await queryRunner.query(`
      IF NOT EXISTS (SELECT 1 FROM sysobjects WHERE name='CreditReportPdf' AND xtype='U')
      CREATE TABLE CreditReportPdf (
          Id              INT IDENTITY(1,1) PRIMARY KEY,
          ReportToken     NVARCHAR(50)  NOT NULL UNIQUE,
          FileName        NVARCHAR(200) NULL,
          ContentType     NVARCHAR(50)  NOT NULL DEFAULT 'application/pdf',
          PdfBytes        VARBINARY(MAX) NOT NULL,
          ByteSize        INT           NULL,
          CreatedUtc      DATETIME2     NOT NULL DEFAULT SYSUTCDATETIME(),
          CONSTRAINT FK_CreditReportPdf_Report FOREIGN KEY (ReportToken) REFERENCES CreditReport(ReportToken)
      )
    `);

    // ---- Child collections (all keyed on ReportToken) ------------------------------
    await queryRunner.query(`
      IF NOT EXISTS (SELECT 1 FROM sysobjects WHERE name='CreditContract' AND xtype='U')
      CREATE TABLE CreditContract (
          Id                  INT IDENTITY(1,1) PRIMARY KEY,
          ReportToken         NVARCHAR(50)  NOT NULL,
          ArtificialCode      NVARCHAR(100) NULL,
          Subscriber          NVARCHAR(100) NULL,
          ContractCode        NVARCHAR(100) NULL,
          TypeOfContract      NVARCHAR(100) NULL,
          ContractSubtype     NVARCHAR(100) NULL,
          ContractStatus      NVARCHAR(50)  NULL,
          PhaseOfContract     NVARCHAR(50)  NULL,
          PurposeOfFinancing  NVARCHAR(100) NULL,
          RoleOfClient        NVARCHAR(50)  NULL,
          TotalAmount         DECIMAL(18,2) NULL,
          CurrentBalance      DECIMAL(18,2) NULL,
          PastDueAmount       DECIMAL(18,2) NULL,
          PastDueDays         INT           NULL,
          InstallmentAmount   DECIMAL(18,2) NULL,
          StartDate           DATE          NULL,
          DateOfLastPayment   DATE          NULL,
          AccountClosureDate  DATE          NULL,
          LastUpdate          DATETIME2     NULL,
          CONSTRAINT FK_CreditContract_Report FOREIGN KEY (ReportToken) REFERENCES CreditReport(ReportToken)
      )
    `);
    await queryRunner.query(`
      IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name='IX_CreditContract_ReportToken')
      CREATE INDEX IX_CreditContract_ReportToken ON CreditContract (ReportToken)
    `);

    await queryRunner.query(`
      IF NOT EXISTS (SELECT 1 FROM sysobjects WHERE name='CreditPaymentCalendar' AND xtype='U')
      CREATE TABLE CreditPaymentCalendar (
          Id            INT IDENTITY(1,1) PRIMARY KEY,
          ReportToken   NVARCHAR(50)  NOT NULL,
          RawJson       NVARCHAR(MAX) NULL,
          CONSTRAINT FK_CreditPaymentCalendar_Report FOREIGN KEY (ReportToken) REFERENCES CreditReport(ReportToken)
      )
    `);
    await queryRunner.query(`
      IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name='IX_CreditPaymentCalendar_ReportToken')
      CREATE INDEX IX_CreditPaymentCalendar_ReportToken ON CreditPaymentCalendar (ReportToken)
    `);

    await queryRunner.query(`
      IF NOT EXISTS (SELECT 1 FROM sysobjects WHERE name='CreditPaymentIncident' AND xtype='U')
      CREATE TABLE CreditPaymentIncident (
          Id            INT IDENTITY(1,1) PRIMARY KEY,
          ReportToken   NVARCHAR(50)  NOT NULL,
          RawJson       NVARCHAR(MAX) NULL,
          CONSTRAINT FK_CreditPaymentIncident_Report FOREIGN KEY (ReportToken) REFERENCES CreditReport(ReportToken)
      )
    `);
    await queryRunner.query(`
      IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name='IX_CreditPaymentIncident_ReportToken')
      CREATE INDEX IX_CreditPaymentIncident_ReportToken ON CreditPaymentIncident (ReportToken)
    `);

    await queryRunner.query(`
      IF NOT EXISTS (SELECT 1 FROM sysobjects WHERE name='CreditJudgement' AND xtype='U')
      CREATE TABLE CreditJudgement (
          Id            INT IDENTITY(1,1) PRIMARY KEY,
          ReportToken   NVARCHAR(50)  NOT NULL,
          RawJson       NVARCHAR(MAX) NULL,
          CONSTRAINT FK_CreditJudgement_Report FOREIGN KEY (ReportToken) REFERENCES CreditReport(ReportToken)
      )
    `);
    await queryRunner.query(`
      IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name='IX_CreditJudgement_ReportToken')
      CREATE INDEX IX_CreditJudgement_ReportToken ON CreditJudgement (ReportToken)
    `);

    await queryRunner.query(`
      IF NOT EXISTS (SELECT 1 FROM sysobjects WHERE name='CreditDispute' AND xtype='U')
      CREATE TABLE CreditDispute (
          Id            INT IDENTITY(1,1) PRIMARY KEY,
          ReportToken   NVARCHAR(50)  NOT NULL,
          RawJson       NVARCHAR(MAX) NULL,
          CONSTRAINT FK_CreditDispute_Report FOREIGN KEY (ReportToken) REFERENCES CreditReport(ReportToken)
      )
    `);
    await queryRunner.query(`
      IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name='IX_CreditDispute_ReportToken')
      CREATE INDEX IX_CreditDispute_ReportToken ON CreditDispute (ReportToken)
    `);

    // ---- CreditCheck (the 30-day validity index) -----------------------------------
    await queryRunner.query(`
      IF NOT EXISTS (SELECT 1 FROM sysobjects WHERE name='CreditCheck' AND xtype='U')
      CREATE TABLE CreditCheck (
          CreditCheckId   INT IDENTITY(1,1) PRIMARY KEY,
          UserId          BIGINT        NOT NULL,
          NationalId      NVARCHAR(30)  NOT NULL,
          CreditinfoId    BIGINT        NULL,
          Status          NVARCHAR(20)  NOT NULL,
          ReportToken     NVARCHAR(50)  NULL,
          FailureReason   NVARCHAR(400) NULL,
          CheckedUtc      DATETIME2     NOT NULL DEFAULT SYSUTCDATETIME(),
          ExpiresUtc      AS DATEADD(DAY, 30, CheckedUtc) PERSISTED,
          CreatedUtc      DATETIME2     NOT NULL DEFAULT SYSUTCDATETIME(),
          CONSTRAINT FK_CreditCheck_User FOREIGN KEY (UserId) REFERENCES users(id),
          CONSTRAINT FK_CreditCheck_ReportToken FOREIGN KEY (ReportToken) REFERENCES CreditReport(ReportToken)
      )
    `);
    await queryRunner.query(`
      IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name='IX_CreditCheck_User_Checked')
      CREATE INDEX IX_CreditCheck_User_Checked ON CreditCheck (UserId, CheckedUtc DESC)
    `);
    await queryRunner.query(`
      IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name='IX_CreditCheck_Status')
      CREATE INDEX IX_CreditCheck_Status ON CreditCheck (Status)
    `);

    // ---- ApplicationCreditCheck (join + consent) -----------------------------------
    await queryRunner.query(`
      IF NOT EXISTS (SELECT 1 FROM sysobjects WHERE name='ApplicationCreditCheck' AND xtype='U')
      CREATE TABLE ApplicationCreditCheck (
          Id              INT IDENTITY(1,1) PRIMARY KEY,
          ApplicationId   BIGINT        NOT NULL,
          CreditCheckId   INT           NOT NULL,
          ConsentGranted  BIT           NOT NULL,
          ConsentSource   NVARCHAR(30)  NULL,
          LinkedUtc       DATETIME2     NOT NULL DEFAULT SYSUTCDATETIME(),
          CONSTRAINT FK_ACC_Check FOREIGN KEY (CreditCheckId) REFERENCES CreditCheck(CreditCheckId),
          CONSTRAINT FK_ACC_Application FOREIGN KEY (ApplicationId) REFERENCES applications(id)
      )
    `);
    await queryRunner.query(`
      IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name='IX_ACC_Application')
      CREATE INDEX IX_ACC_Application ON ApplicationCreditCheck (ApplicationId)
    `);

    // ---- applications.credit_check_status (existing snake_case table) -------------
    await queryRunner.query(`
      IF NOT EXISTS (
        SELECT 1 FROM sys.columns
        WHERE object_id = OBJECT_ID('applications') AND name = 'credit_check_status'
      )
        ALTER TABLE applications
        ADD credit_check_status NVARCHAR(20) NULL
    `);

    // ---- api_configurations seed for the Creditinfo bureau (QA host/creds) --------
    // Environment is 'QA' (not 'STAGING') to match the Admin > API Configurations
    // UI, which only offers a QA/PRODUCTION toggle (see ApiIntegrationsPage.tsx) —
    // the same convention already used for NEDBANK_FUNERAL. The host values below
    // are Creditinfo's own "-stage" hosts, which is what QA points at here.
    // Secret values are empty and must be set via the Admin UI (encrypted on save),
    // mirroring the NEDBANK_FUNERAL seed pattern in CreateApiConfigurationsTables.
    const seeds: Array<{ key: string; isSecret: number; desc: string; value: string }> = [
      { key: 'AUTH_HOST', isSecret: 0, desc: 'Creditinfo OAuth token host', value: 'https://auth-stage.creditinfo.com.na' },
      { key: 'DATA_HOST', isSecret: 0, desc: 'Creditinfo bureau data API host', value: 'https://json-stage.creditinfo.com.na' },
      { key: 'CLIENT_ID', isSecret: 1, desc: 'Creditinfo OAuth client_id', value: '' },
      { key: 'CLIENT_SECRET', isSecret: 1, desc: 'Creditinfo OAuth client_secret', value: '' },
      { key: 'SCOPE', isSecret: 0, desc: 'Creditinfo OAuth scope', value: '' },
    ];
    for (const s of seeds) {
      await queryRunner.query(`
        IF NOT EXISTS (
          SELECT 1 FROM api_configurations
          WHERE service_key = 'CREDITINFO' AND environment = 'QA' AND config_key = '${s.key}'
        )
        INSERT INTO api_configurations (service_key, environment, config_key, config_value, is_secret, description, updated_by)
        VALUES ('CREDITINFO', 'QA', '${s.key}', '${s.value}', ${s.isSecret}, '${s.desc}', 'migration')
      `);
    }

    console.log('[Migration] Created credit-check tables (CreditReport, CreditReportPdf, CreditContract, CreditPaymentCalendar, CreditPaymentIncident, CreditJudgement, CreditDispute, CreditCheck, ApplicationCreditCheck) and applications.credit_check_status');
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DELETE FROM api_configurations WHERE service_key = 'CREDITINFO' AND environment = 'QA'
    `);

    await queryRunner.query(`
      IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID('applications') AND name = 'credit_check_status')
        ALTER TABLE applications DROP COLUMN credit_check_status
    `);

    await queryRunner.query(`DROP TABLE IF EXISTS ApplicationCreditCheck`);
    await queryRunner.query(`DROP TABLE IF EXISTS CreditCheck`);
    await queryRunner.query(`DROP TABLE IF EXISTS CreditDispute`);
    await queryRunner.query(`DROP TABLE IF EXISTS CreditJudgement`);
    await queryRunner.query(`DROP TABLE IF EXISTS CreditPaymentIncident`);
    await queryRunner.query(`DROP TABLE IF EXISTS CreditPaymentCalendar`);
    await queryRunner.query(`DROP TABLE IF EXISTS CreditContract`);
    await queryRunner.query(`DROP TABLE IF EXISTS CreditReportPdf`);
    await queryRunner.query(`DROP TABLE IF EXISTS CreditReport`);

    console.log('[Migration] Dropped credit-check tables and applications.credit_check_status');
  }
}
