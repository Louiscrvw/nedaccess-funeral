/**
 * Content Scanner for detecting dangerous file content
 * 
 * Detects:
 * - Embedded scripts (JavaScript, VBScript)
 * - Executable markers (PE, ELF, Mach-O)
 * - Dangerous PDF features (JavaScript, launch actions)
 * - Polyglot files (files pretending to be multiple types)
 * - ZIP bombs and nested archives
 */

/**
 * Result of content scanning
 */
export interface ContentScanResult {
  isDangerous: boolean;
  threats: string[];
  warnings: string[];
}

/**
 * Magic bytes for executable file formats
 */
const EXECUTABLE_SIGNATURES = {
  PE: [0x4d, 0x5a], // MZ (Windows PE)
  ELF: [0x7f, 0x45, 0x4c, 0x46], // ELF (Linux executables)
  MACH_O: [0xfe, 0xed, 0xfa, 0xce], // Mach-O (macOS)
  MACH_O_64: [0xfe, 0xed, 0xfa, 0xcf], // Mach-O 64-bit
  JAVA_CLASS: [0xca, 0xfe, 0xba, 0xbe], // Java class file
  DEX: [0x64, 0x65, 0x78, 0x0a], // Android DEX
};

/**
 * Dangerous patterns in file content (case-insensitive)
 */
const DANGEROUS_PATTERNS = [
  // JavaScript patterns
  /<script[\s\S]*?>[\s\S]*?<\/script>/gi,
  /javascript:/gi,
  /onerror\s*=/gi,
  /onload\s*=/gi,
  
  // VBScript patterns
  /<script[\s\S]*?vbscript[\s\S]*?>/gi,
  
  // Command injection patterns
  /\beval\s*\(/gi,
  /\bexec\s*\(/gi,
  /\bsystem\s*\(/gi,
  
  // PHP code execution
  /<\?php/gi,
  /<\?=/gi,
  
  // ASP/ASPX
  /<%[\s\S]*?%>/gi,
];

/**
 * PDF-specific dangerous patterns
 */
const PDF_DANGEROUS_PATTERNS = [
  // JavaScript in PDF
  /\/JavaScript/gi,
  /\/JS\s/gi,
  /\/AA\s/gi, // Automatic Action
  /\/OpenAction/gi,
  /\/Launch/gi, // Launch external program
  /\/SubmitForm/gi,
  /\/ImportData/gi,
  /\/GoToR/gi, // Go to remote
  /\/URI\s/gi, // URI action (can be dangerous)
];

/**
 * Signatures of genuinely malicious JavaScript embedded in a PDF (exploit
 * shellcode, unsafe API usage) as opposed to benign Acrobat form-field
 * scripts (e.g. AFNumber_Format, AFDate_FormatEx for currency/date
 * formatting) that ship with virtually every digitally-generated form or
 * bank statement PDF and should not, by themselves, block an upload.
 */
const DANGEROUS_JS_INDICATORS = [
  /\beval\s*\(/gi,
  /\bunescape\s*\(/gi,
  /String\.fromCharCode\s*\(/gi,
  /Collab\./gi,
  /util\.printf\s*\(/gi,
  /getAnnots\s*\(/gi,
  /exportDataObject/gi,
  /launchURL\s*\(/gi,
  /this\.getURL\s*\(/gi,
  /ActiveXObject/gi,
  /spell\.customDictionaryOpen/gi,
  /(?:%u[0-9a-f]{4}){4,}/gi, // hex shellcode / heap-spray pattern
];

/**
 * Check if buffer starts with executable signature
 */
function hasExecutableSignature(buffer: Buffer): boolean {
  for (const [name, signature] of Object.entries(EXECUTABLE_SIGNATURES)) {
    if (buffer.length >= signature.length) {
      let matches = true;
      for (let i = 0; i < signature.length; i++) {
        if (buffer[i] !== signature[i]) {
          matches = false;
          break;
        }
      }
      if (matches) {
        return true;
      }
    }
  }
  return false;
}

/**
 * Scan buffer for embedded scripts and dangerous patterns
 */
function scanForScripts(buffer: Buffer): string[] {
  const threats: string[] = [];
  
  // Convert buffer to string for pattern matching (first 100KB only for performance)
  const maxScanSize = 100 * 1024; // 100KB
  const scanBuffer = buffer.slice(0, Math.min(buffer.length, maxScanSize));
  const content = scanBuffer.toString('utf-8', 0, scanBuffer.length);

  // Check for dangerous patterns
  for (const pattern of DANGEROUS_PATTERNS) {
    pattern.lastIndex = 0; // patterns are module-level singletons reused across scans
    if (pattern.test(content)) {
      threats.push(`Detected potentially dangerous pattern: ${pattern.source.substring(0, 50)}`);
    }
  }

  return threats;
}

/**
 * Check whether the PDF's JavaScript content contains known exploit or
 * unsafe-API signatures, as opposed to ordinary Acrobat form-field scripts.
 */
function hasSuspiciousJavaScript(content: string): boolean {
  return DANGEROUS_JS_INDICATORS.some((pattern) => {
    pattern.lastIndex = 0;
    return pattern.test(content);
  });
}

/**
 * Scan PDF for dangerous features
 */
function scanPdfContent(buffer: Buffer): string[] {
  const threats: string[] = [];
  
  // Check if it's actually a PDF
  const pdfHeader = buffer.slice(0, 5).toString('utf-8');
  if (!pdfHeader.startsWith('%PDF-')) {
    return threats; // Not a PDF, skip PDF-specific checks
  }

  // Convert buffer to string for pattern matching (scan full file for PDFs)
  const content = buffer.toString('utf-8', 0, buffer.length);

  // Check for dangerous PDF features
  // BUT: Be more lenient with common features in legitimate scanned PDFs
  const isScanned = isLikelyScannedPdf(content);
  
  for (const pattern of PDF_DANGEROUS_PATTERNS) {
    // Skip certain patterns for scanned PDFs (ID cards, bank statements, etc.)
    // These patterns often appear in legitimate documents and cause false positives
    const patternSource = pattern.source;
    const isAAPattern = patternSource.includes('/AA');
    const isURIPattern = patternSource.includes('/URI');
    const isOpenActionPattern = patternSource.includes('/OpenAction');
    const isJsPattern = patternSource.includes('JavaScript') || patternSource.includes('/JS');
    
    // /AA, /URI, and /OpenAction are common in scanned documents for:
    // - Setting initial view/zoom
    // - Displaying metadata
    // - Auto-fitting to window
    // Only flag these if the PDF has actual JavaScript code
    if ((isAAPattern || isURIPattern || isOpenActionPattern) && isScanned) {
      // Skip these patterns for scanned PDFs (too many false positives)
      continue;
    }
    
    pattern.lastIndex = 0; // patterns are module-level singletons reused across scans
    if (!pattern.test(content)) {
      continue;
    }

    if (isJsPattern) {
      // A bare /JS or /JavaScript action is common in digitally-generated
      // form/statement PDFs (e.g. bank statement templates with currency or
      // date formatting scripts) and is not inherently dangerous. Only flag
      // it if the embedded script itself contains known exploit/malicious
      // API usage.
      if (hasSuspiciousJavaScript(content)) {
        threats.push(
          `Detected dangerous PDF feature: ${pattern.source.substring(0, 50)} with suspicious JavaScript content`
        );
      }
      continue;
    }
    
    threats.push(`Detected dangerous PDF feature: ${pattern.source.substring(0, 50)}`);
  }

  return threats;
}

/**
 * Heuristic to detect if a PDF is likely a scanned document
 * Scanned PDFs typically have large image streams and minimal text/structure
 */
function isLikelyScannedPdf(pdfContent: string): boolean {
  // Look for indicators of scanned PDFs:
  // 1. Image XObjects (/Type /XObject /Subtype /Image)
  // 2. DCTDecode (JPEG compression) or FlateDecode (ZIP compression) for images
  // 3. Limited text content (no /Font with significant text)
  
  const imageCount = (pdfContent.match(/\/Type\s*\/XObject[\s\S]{0,100}\/Subtype\s*\/Image/g) || []).length;
  const dctDecodeCount = (pdfContent.match(/\/DCTDecode/g) || []).length;
  const flateDecodeCount = (pdfContent.match(/\/FlateDecode/g) || []).length;
  
  // If PDF has multiple images with compression, it's likely a scan
  const hasSignificantImages = imageCount >= 1 || dctDecodeCount >= 1 || flateDecodeCount >= 2;
  
  // Check for minimal JavaScript (legitimate scanned PDFs shouldn't have much JS)
  const jsCount = (pdfContent.match(/\/JavaScript/gi) || []).length;
  const hasMinimalJavaScript = jsCount <= 1; // Allow 1 for potential reader metadata
  
  return hasSignificantImages && hasMinimalJavaScript;
}

/**
 * Check for polyglot files (files with multiple valid format signatures)
 */
function checkForPolyglot(buffer: Buffer): string[] {
  const warnings: string[] = [];
  
  if (buffer.length < 100) {
    return warnings; // Too small to be a polyglot
  }

  // Check for multiple file signatures
  const signatures: string[] = [];
  
  // PDF signature
  if (buffer.slice(0, 5).toString('utf-8').startsWith('%PDF-')) {
    signatures.push('PDF');
  }
  
  // JPEG signature
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    signatures.push('JPEG');
  }
  
  // PNG signature
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47
  ) {
    signatures.push('PNG');
  }
  
  // ZIP signature (also used by DOCX, etc.)
  if (buffer[0] === 0x50 && buffer[1] === 0x4b && buffer[2] === 0x03 && buffer[3] === 0x04) {
    signatures.push('ZIP');
  }
  
  // Check for hidden ZIP content in images (polyglot technique)
  if (signatures.includes('JPEG') || signatures.includes('PNG')) {
    // Search for ZIP signature later in the file
    for (let i = 100; i < Math.min(buffer.length - 4, 10000); i++) {
      if (
        buffer[i] === 0x50 &&
        buffer[i + 1] === 0x4b &&
        buffer[i + 2] === 0x03 &&
        buffer[i + 3] === 0x04
      ) {
        warnings.push('Possible polyglot file: image with embedded archive');
        break;
      }
    }
  }

  return warnings;
}

/**
 * Check for ZIP bomb indicators (nested compression)
 */
function checkZipBomb(buffer: Buffer): string[] {
  const warnings: string[] = [];
  
  // Check if it's a ZIP file
  if (buffer.length < 4) return warnings;
  if (!(buffer[0] === 0x50 && buffer[1] === 0x4b && buffer[2] === 0x03 && buffer[3] === 0x04)) {
    return warnings;
  }

  // Basic heuristic: very small file with ZIP signature might be suspicious
  // Real ZIP bomb detection would require decompression, which is risky
  if (buffer.length < 1000) {
    warnings.push('Unusually small ZIP file detected (potential ZIP bomb)');
  }

  return warnings;
}

/**
 * Scan file content for dangerous patterns and threats
 * 
 * @param fileBuffer - File content to scan
 * @param mimeType - Detected MIME type of the file
 * @returns Scan result with detected threats and warnings
 */
export function scanFileContent(
  fileBuffer: Buffer,
  mimeType: string
): ContentScanResult {
  const result: ContentScanResult = {
    isDangerous: false,
    threats: [],
    warnings: [],
  };

  // 1. Check for executable signatures (always dangerous in document uploads)
  if (hasExecutableSignature(fileBuffer)) {
    result.threats.push('File contains executable code signature');
    result.isDangerous = true;
  }

  // 2. Scan for embedded scripts (skip for binary formats to avoid false positives)
  // PDFs are binary files - their content can contain byte sequences that look like code patterns
  // when interpreted as UTF-8 text. PDFs have their own dedicated scanner (scanPdfContent).
  const binaryTypes = [
    'image/jpeg',
    'image/jpg',
    'image/png',
    'image/gif',
    'image/webp',
    'image/bmp',
    'image/tiff',
    'application/pdf', // PDFs are binary - use scanPdfContent instead
  ];
  
  if (!binaryTypes.includes(mimeType.toLowerCase())) {
    const scriptThreats = scanForScripts(fileBuffer);
    if (scriptThreats.length > 0) {
      result.threats.push(...scriptThreats);
      result.isDangerous = true;
    }
  }

  // 3. PDF-specific scanning
  if (mimeType === 'application/pdf') {
    const pdfThreats = scanPdfContent(fileBuffer);
    if (pdfThreats.length > 0) {
      // PDF with JavaScript is dangerous
      result.threats.push(...pdfThreats);
      result.isDangerous = true;
    }
  }

  // 4. Check for polyglot files (warning only, not necessarily dangerous)
  const polyglotWarnings = checkForPolyglot(fileBuffer);
  if (polyglotWarnings.length > 0) {
    result.warnings.push(...polyglotWarnings);
    // Consider polyglots dangerous if there are other threats
    if (result.threats.length > 0) {
      result.isDangerous = true;
    }
  }

  // 5. Check for ZIP bombs (warning)
  const zipWarnings = checkZipBomb(fileBuffer);
  if (zipWarnings.length > 0) {
    result.warnings.push(...zipWarnings);
  }

  return result;
}

/**
 * Quick check for obviously dangerous content
 * (Used for early rejection before full scan)
 */
export function isObviouslyDangerous(fileBuffer: Buffer): boolean {
  // Check first 100 bytes for executable signatures
  return hasExecutableSignature(fileBuffer);
}

