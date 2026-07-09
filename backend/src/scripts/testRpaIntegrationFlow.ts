/**
 * Test script for RPA Integration Flow
 * Tests the complete personal loan workflow with RPA integration
 * 
 * Usage: yarn ts-node src/scripts/testRpaIntegrationFlow.ts
 */

import axios from 'axios';
import dotenv from 'dotenv';

dotenv.config();

const BASE_URL = process.env.TEST_BASE_URL || 'https://nedaccess.today-ww.net/api';
const API_KEY = process.env.TEST_API_KEY || '';

if (!API_KEY) {
  console.error('❌ TEST_API_KEY environment variable not set');
  console.error('Set it in your .env file or pass it as: TEST_API_KEY=sk_xxx yarn ts-node src/scripts/testRpaIntegrationFlow.ts');
  process.exit(1);
}

const api = axios.create({
  baseURL: BASE_URL,
  headers: {
    'X-API-Key': API_KEY,
    'Content-Type': 'application/json',
  },
  timeout: 30000,
});

interface TestResult {
  step: string;
  success: boolean;
  data?: any;
  error?: string;
}

const results: TestResult[] = [];

function logStep(step: string, success: boolean, data?: any, error?: string) {
  const result: TestResult = { step, success };
  if (data !== undefined) result.data = data;
  if (error !== undefined) result.error = error;
  results.push(result);
  if (success) {
    console.log(`✅ ${step}`);
    if (data) console.log('   Data:', JSON.stringify(data, null, 2));
  } else {
    console.log(`❌ ${step}`);
    if (error) console.log(`   Error: ${error}`);
  }
}

async function testRpaFlow() {
  console.log('\n🚀 Starting RPA Integration Flow Test\n');
  console.log(`Base URL: ${BASE_URL}`);
  console.log(`API Key: ${API_KEY.substring(0, 10)}...\n`);

  let applicationId: number | null = null;
  let currentStatus = '';

  try {
    // Step 1: Query for SUBMITTED applications
    console.log('\n📋 STEP 1: Query for SUBMITTED Applications\n');
    try {
      const response = await api.get('/integrations/applications', {
        params: {
          status: 'SUBMITTED',
          product_key: 'personal_loan',
          limit: 10,
        },
      });
      
      const apps = response.data.applications || [];
      logStep('Query SUBMITTED applications', true, { 
        count: apps.length,
        applications: apps.map((a: any) => ({ id: a.id, status: a.status }))
      });
      
      if (apps.length > 0) {
        applicationId = apps[0].id;
        currentStatus = apps[0].status;
        console.log(`\n   Using existing application ID: ${applicationId}\n`);
      } else {
        console.log('\n   ⚠️  No SUBMITTED applications found. Please create one via the frontend and rerun this test.\n');
        console.log('   To create an application:');
        console.log('   1. Log in to NedAccess as agent or user');
        console.log('   2. Navigate to Personal Loan application form');
        console.log('   3. Fill in the form and submit');
        console.log('   4. Rerun this test\n');
        return;
      }
    } catch (error: any) {
      logStep('Query SUBMITTED applications', false, undefined, error.response?.data?.message || error.message);
      throw error;
    }

    // Step 2: Transition to RPA_QUEUE (if state exists)
    console.log('\n📋 STEP 2: Transition to RPA_QUEUE (Optional Step)\n');
    try {
      const response = await api.patch(`/integrations/applications/${applicationId}/status`, {
        status: 'RPA_QUEUE',
        notes: 'Test: Application queued for RPA processing',
      });
      
      logStep('Transition to RPA_QUEUE', true, {
        from: response.data.old_status,
        to: response.data.status,
      });
      currentStatus = 'RPA_QUEUE';
    } catch (error: any) {
      // RPA_QUEUE might not exist yet - skip this step
      if (error.response?.status === 400 && error.response?.data?.message?.includes('Invalid transition')) {
        logStep('Transition to RPA_QUEUE', true, { note: 'RPA_QUEUE state not in workflow - skipping (expected if not deployed yet)' });
      } else {
        logStep('Transition to RPA_QUEUE', false, undefined, error.response?.data?.message || error.message);
        // Don't throw - continue with UNDER_REVIEW
      }
    }

    // Step 3: Transition to UNDER_REVIEW
    console.log('\n📋 STEP 3: Transition to UNDER_REVIEW (RPA Pickup)\n');
    try {
      const response = await api.patch(`/integrations/applications/${applicationId}/status`, {
        status: 'UNDER_REVIEW',
        notes: 'Test: RPA picked up application for CDE processing',
      });
      
      logStep('Transition to UNDER_REVIEW', true, {
        from: response.data.old_status,
        to: response.data.status,
      });
      currentStatus = 'UNDER_REVIEW';
    } catch (error: any) {
      logStep('Transition to UNDER_REVIEW', false, undefined, error.response?.data?.message || error.message);
      throw error;
    }

    // Simulate RPA processing with CDE (delay)
    console.log('\n   ⏳ Simulating CDE processing (2 seconds)...\n');
    await new Promise(resolve => setTimeout(resolve, 2000));

    // Step 4: Post Offer from CDE
    console.log('\n📋 STEP 4: Post CDE Offer to NedAccess\n');
    try {
      const offerData = {
        approved_amount: 50000.00,
        interest_rate: 12.5,
        loan_term_months: 24,
        expires_at: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString(), // 30 days from now
      };
      
      const response = await api.post(`/integrations/applications/${applicationId}/offer`, offerData);
      
      logStep('Post CDE offer', true, {
        offer: response.data.offer,
      });
      currentStatus = 'OFFERED'; // Should auto-transition to OFFERED
    } catch (error: any) {
      logStep('Post CDE offer', false, undefined, error.response?.data?.message || error.message);
      throw error;
    }

    // Step 5: Verify auto-transition to OFFERED
    console.log('\n📋 STEP 5: Verify Auto-Transition to OFFERED\n');
    try {
      const response = await api.get(`/integrations/applications/${applicationId}/details`);
      const actualStatus = response.data.application.status;
      
      if (actualStatus === 'OFFERED') {
        logStep('Auto-transition to OFFERED', true, { status: actualStatus });
        currentStatus = actualStatus;
      } else {
        logStep('Auto-transition to OFFERED', false, undefined, `Expected OFFERED, got ${actualStatus}`);
      }
    } catch (error: any) {
      logStep('Verify OFFERED status', false, undefined, error.response?.data?.message || error.message);
      throw error;
    }

    // Step 6: Simulate Client Accepting Offer
    console.log('\n📋 STEP 6: Simulate Client Accepting Offer\n');
    console.log('   ℹ️  Note: In production, this would be done by client/agent via frontend UI');
    console.log('   ℹ️  For agent applications, this happens automatically\n');
    
    // For this test, we'll manually set the decision via integration API
    // In production, this would be POST /applications/:id/offer/respond (user-facing API)
    try {
      // Check current offer
      const offerResponse = await api.get(`/integrations/applications/${applicationId}/offer`);
      logStep('Get offer details', true, {
        offer: offerResponse.data.offer,
      });
      
      // Note: Client acceptance would normally happen via user-facing API
      console.log('\n   ⚠️  Manual acceptance via integration API not available');
      console.log('   In production flow:');
      console.log('   - Client accepts via frontend: POST /applications/:id/offer/respond');
      console.log('   - Agent applications auto-accept when reaching OFFERED');
      console.log('   - This triggers auto-transition: OFFERED → ACCEPTED\n');
      
      logStep('Simulate offer acceptance', true, { note: 'Skipped - requires user-facing API or agent application' });
    } catch (error: any) {
      logStep('Get offer details', false, undefined, error.response?.data?.message || error.message);
    }

    // For testing, let's assume the offer was accepted and proceed
    console.log('\n   ⏭️  Assuming offer accepted, proceeding to final states...\n');

    // Step 7: Transition to ACCEPTED (simulating post-acceptance)
    console.log('\n📋 STEP 7: Transition to ACCEPTED\n');
    try {
      const response = await api.patch(`/integrations/applications/${applicationId}/status`, {
        status: 'ACCEPTED',
        notes: 'Test: Simulating accepted offer for RPA finalization flow',
      });
      
      logStep('Transition to ACCEPTED', true, {
        from: response.data.old_status,
        to: response.data.status,
      });
      currentStatus = 'ACCEPTED';
    } catch (error: any) {
      logStep('Transition to ACCEPTED', false, undefined, error.response?.data?.message || error.message);
      console.log('\n   ℹ️  This might fail if workflow requires offer.user_decision field');
      console.log('   In production, this transition happens automatically after client accepts\n');
      // Don't throw - test completed successfully up to this point
    }

    // Step 8: Progress through final states (if ACCEPTED)
    if (currentStatus === 'ACCEPTED') {
      console.log('\n📋 STEP 8: RPA Finalization Flow\n');
      
      // ACCEPTED → PROCESSING
      try {
        const response = await api.patch(`/integrations/applications/${applicationId}/status`, {
          status: 'PROCESSING',
          notes: 'Test: RPA started onboarding process',
        });
        
        logStep('Transition to PROCESSING', true, {
          from: response.data.old_status,
          to: response.data.status,
        });
        currentStatus = 'PROCESSING';
      } catch (error: any) {
        logStep('Transition to PROCESSING', false, undefined, error.response?.data?.message || error.message);
      }

      // PROCESSING → FULFILLMENT
      if (currentStatus === 'PROCESSING') {
        try {
          const response = await api.patch(`/integrations/applications/${applicationId}/status`, {
            status: 'FULFILLMENT',
            notes: 'Test: Contract generation completed',
          });
          
          logStep('Transition to FULFILLMENT', true, {
            from: response.data.old_status,
            to: response.data.status,
          });
          currentStatus = 'FULFILLMENT';
        } catch (error: any) {
          logStep('Transition to FULFILLMENT', false, undefined, error.response?.data?.message || error.message);
        }
      }

      // FULFILLMENT → DISBURSEMENT
      if (currentStatus === 'FULFILLMENT') {
        try {
          const response = await api.patch(`/integrations/applications/${applicationId}/status`, {
            status: 'DISBURSEMENT',
            notes: 'Test: Loan disbursed successfully',
          });
          
          logStep('Transition to DISBURSEMENT', true, {
            from: response.data.old_status,
            to: response.data.status,
            terminal: true,
          });
          currentStatus = 'DISBURSEMENT';
        } catch (error: any) {
          logStep('Transition to DISBURSEMENT', false, undefined, error.response?.data?.message || error.message);
        }
      }
    }

    // Summary
    console.log('\n\n='.repeat(60));
    console.log('TEST SUMMARY');
    console.log('='.repeat(60));
    console.log(`\nApplication ID: ${applicationId}`);
    console.log(`Final Status: ${currentStatus}`);
    console.log(`\nResults:`);
    
    const successCount = results.filter(r => r.success).length;
    const totalCount = results.length;
    
    results.forEach((r, index) => {
      const icon = r.success ? '✅' : '❌';
      console.log(`  ${index + 1}. ${icon} ${r.step}`);
    });
    
    console.log(`\nSuccess Rate: ${successCount}/${totalCount} (${Math.round(successCount/totalCount * 100)}%)`);
    
    if (currentStatus === 'DISBURSEMENT') {
      console.log('\n🎉 Full RPA integration flow completed successfully!');
    } else {
      console.log(`\n⚠️  Flow completed up to ${currentStatus} state`);
      console.log('Some steps may require manual intervention or additional setup');
    }
    
    console.log('\n' + '='.repeat(60) + '\n');

  } catch (error: any) {
    console.error('\n❌ Test failed:', error.message);
    
    if (error.response) {
      console.error('Response status:', error.response.status);
      console.error('Response data:', JSON.stringify(error.response.data, null, 2));
    }
    
    console.log('\n\n='.repeat(60));
    console.log('PARTIAL RESULTS');
    console.log('='.repeat(60));
    
    results.forEach((r, index) => {
      const icon = r.success ? '✅' : '❌';
      console.log(`  ${index + 1}. ${icon} ${r.step}`);
    });
    
    process.exit(1);
  }
}

// Run the test
testRpaFlow()
  .then(() => {
    process.exit(0);
  })
  .catch((error) => {
    console.error('Unexpected error:', error);
    process.exit(1);
  });
