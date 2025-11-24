/**
 * [SEARCH] CSRF TOKEN DIAGNOSTIC TOOL Utility
 * Run this in browser console to diagnose CSRF issues
 */

export function diagnoseCsrfIssue() {
  console.clear();
  console.log('========================================');
  console.log('[SEARCH] CSRF TOKEN DIAGNOSTIC TOOL');
  console.log('========================================');
  console.log('');

  // Check all cookies
  console.log('[SEARCH] [CLIPBOARD] ALL COOKIES:');
  const allCookies = document.cookie.split(';').map(c => c.trim());
  if (allCookies.length === 0 || allCookies[0] === '') {
    console.error('= [X] NO COOKIES FOUND!!');
    console.log('This means either:');
    console.log('  1. Backend is not setting any cookies');
    console.log('  2. Cookies are httpOnly (can\'t be read by JavaScript)');
    console.log('  3. Cookie domain/path is misconfigured');
  } else {
    allCookies.forEach(cookie => {
      const [name, value] = cookie.split('=');
      const isCsrf = name.includes('csrf') || name.includes('CSRF') || name.includes('XSRF');
      const marker = isCsrf ? '[KEY]' : '  ';
      console.log(`${marker} ${name} = ${value?.substring(0, 20)}${value?.length > 20 ? '...' : ''}`);
    });
  }
  console.log('');

  // Check for CSRF token specifically
  console.log('[SEARCH]= [SEARCH] CSRF TOKEN CHECK:');
  const csrfNames = ['XSRF-TOKEN', 'csrf-token', '_csrf', 'CSRF-TOKEN', 'csrfToken'];
  let foundCsrf = false;
  
  for (const name of csrfNames) {
    const cookies = document.cookie.split(';');
    const cookie = cookies.find(c => c.trim().startsWith(name + '='));
    if (cookie) {
      const value = cookie.split('=')[1];
      console.log(` [OK] Found: ${name} = ${value?.substring(0, 30)}...`);
      foundCsrf = true;
    } else {
      console.log(`= Not [OK] Found: ${name}`);
    }
  }
  
  if (!foundCsrf) {
    console.error('');
    console.error('[ALERT] NO CSRF TOKEN FOUND IN COOKIES!');
    console.error('');
    console.error('BACKEND MUST SET CSRF COOKIE ON LOGIN:');
    console.error('  res.cookie("XSRF-TOKEN", req.csrfToken(), {');
    console.error('    httpOnly: false,  // =- CRITICAL');
    console.error('    secure: true,');
    console.error('    sameSite: "lax",');
    console.error('    domain: ".today-ww.net"  // or undefined');
    console.error('  });');
  }
  console.log('');

  // Check localStorage
  console.log('[STORAGE] [STORAGE] LOCAL STORAGE:');
  const authToken = localStorage.getItem('accessToken');
  const user = localStorage.getItem('user');
  console.log(`  accessToken: ${authToken ? authToken.substring(0, 20) + '...' : 'NOT FOUND'}`);
  console.log(`  user: ${user ? 'EXISTS' : 'NOT FOUND'}`);
  console.log('');

  // Check current domain
  console.log('[GLOBE]= [GLOBE] CURRENT CONTEXT:');
  console.log(`  Domain: ${window.location.hostname}`);
  console.log(`  Protocol: ${window.location.protocol}`);
  console.log(`  Port: ${window.location.port || 'default'}`);
  console.log(`  Full URL: ${window.location.href}`);
  console.log('');

  // Recommendations
  console.log('[TIP] [TIP] RECOMMENDATIONS:');
  if (!foundCsrf) {
    console.log('');
    console.log('1= CHECK BACKEND RESPONSE HEADERS:');
    console.log('   * Open DevTools > Network');
    console.log('   * Find POST /auth/login request');
    console.log('   * Check Response Headers for Set-Cookie');
    console.log('   * Should contain: Set-Cookie: XSRF-TOKEN=...; Path=/; ...');
    console.log('');
    console.log('2= VERIFY BACKEND CSRF MIDDLEWARE:');
    console.log('   * Ensure csurf middleware is configured');
    console.log('   * Cookie must have httpOnly: false');
    console.log('   * Cookie domain should match frontend domain');
    console.log('');
    console.log('3= CHECK CORS CONFIGURATION:');
    console.log('   * Backend must allow credentials');
    console.log('   * cors({ credentials: true, origin: "..." })');
    console.log('');
  }

  console.log('========================================');
  console.log('');
  
  return {
    hasCookies: allCookies.length > 0 && allCookies[0] !== '',
    hasCsrfToken: foundCsrf,
    hasAuthToken: !!authToken,
    cookies: allCookies,
  };
}

// Test CSRF token fetching
export async function testCsrfFetch() {
  console.clear();
  console.log('========================================');
  console.log('[TEST] [TEST] TESTING CSRF TOKEN FETCH TOKEN FETCH');
  console.log('========================================');
  console.log('');

  console.log('[SEARCH] [CLIPBOARD] BEFORE: Checking existing cookies...');
  const beforeCookies = document.cookie;
  console.log('  Cookies:', beforeCookies || 'NONE');
  console.log('');

  console.log('[SEARCH]" [RELOAD] FETCHING: Calling GET /auth/csrf-token...');
  try {
    const response = await fetch('/api/auth/csrf-token', {
      method: 'GET',
      credentials: 'include',
      headers: {
        'X-Requested-With': 'XMLHttpRequest'
      }
    });

    console.log(' Response Status:', response.status, response.statusText);
    console.log('');

    console.log('[SEARCH] [CLIPBOARD] AFTER: Checking cookies again...');
    const afterCookies = document.cookie;
    console.log('  Cookies:', afterCookies || 'NONE');
    console.log('');

    const csrfNames = ['XSRF-TOKEN', 'csrf-token', '_csrf'];
    let foundToken = false;
    for (const name of csrfNames) {
      const cookie = document.cookie.split(';').find(c => c.trim().startsWith(name + '='));
      if (cookie) {
        const value = cookie.split('=')[1];
        console.log(` Found ${name}:`, value?.substring(0, 30) + '...');
        foundToken = true;
      }
    }

    if (!foundToken) {
      console.error('= NO CSRF TOKEN FOUND AFTER FETCH!');
      console.error('');
      console.error('Possible issues:');
      console.error('  1. Backend not setting cookie with httpOnly: false');
      console.error('  2. Cookie domain mismatch');
      console.error('  3. CORS not allowing credentials');
    } else {
      console.log('');
      console.log(' [SUCCESS] SUCCESS! CSRF token is now available!');
    }

  } catch (error) {
    console.error('= [X] FETCH FAILED:', error);
  }

  console.log('');
  console.log('========================================');
}

// Expose to window for easy console access
if (typeof window !== 'undefined') {
  (window as any).diagnoseCsrf = diagnoseCsrfIssue;
  (window as any).testCsrfFetch = testCsrfFetch;
  console.log('[TIP] TIP: Run diagnoseCsrf() in console to diagnose CSRF issues');
  console.log('[TIP] TIP: Run testCsrfFetch() to test CSRF token endpoint');
}

