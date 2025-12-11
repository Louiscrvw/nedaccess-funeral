const Bull = require('bull');
const ocrQueue = new Bull('ocr-processing', 'redis://localhost:6379');

(async () => {
  await ocrQueue.add({
    applicationDocumentId: 35,
    applicationId: 4,
    docKey: 'payslip',
    mode: 'QUERIES',
    queries: [
      { alias: 'gross_salary', text: 'What is the gross salary amount?' },
      { alias: 'net_salary', text: 'What is the net salary amount?' },
      { alias: 'employer_name', text: 'What is the employer name?' },
      { alias: 'employee_name', text: 'What is the employee name?' },
      { alias: 'pay_period', text: 'What is the pay period or pay date?' }
    ]
  }, { priority: 1, jobId: 'ocr-35-v2' });
  
  await ocrQueue.add({
    applicationDocumentId: 36,
    applicationId: 4,
    docKey: 'bank_statement',
    mode: 'QUERIES',
    queries: [
      { alias: 'bank_name', text: 'What is the bank name on this statement?' },
      { alias: 'account_holder', text: 'What is the account holder name?' },
      { alias: 'account_number', text: 'What is the account number?' }
    ]
  }, { priority: 1, jobId: 'ocr-36-v2' });
  
  console.log('Jobs enqueued!');
  await ocrQueue.close();
})();
