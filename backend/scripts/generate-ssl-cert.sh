#!/bin/bash

###############################################################################
# SSL Certificate Generation Script
# Generates self-signed SSL certificates for development/testing
###############################################################################

set -e

# Configuration
CERT_DIR="./ssl"
DAYS_VALID=365
COUNTRY="NA"
STATE="Khomas"
CITY="Windhoek"
ORG="VerifyToday"
COMMON_NAME="localhost"

# Colors
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m' # No Color

echo -e "${GREEN}═══════════════════════════════════════════════════════${NC}"
echo -e "${GREEN}   SSL Certificate Generator (Self-Signed)${NC}"
echo -e "${GREEN}═══════════════════════════════════════════════════════${NC}"
echo ""

# Parse arguments
while [[ $# -gt 0 ]]; do
  case $1 in
    --domain)
      COMMON_NAME="$2"
      shift 2
      ;;
    --days)
      DAYS_VALID="$2"
      shift 2
      ;;
    --output)
      CERT_DIR="$2"
      shift 2
      ;;
    *)
      echo -e "${RED}Unknown option: $1${NC}"
      exit 1
      ;;
  esac
done

echo -e "${YELLOW}Configuration:${NC}"
echo "  Domain: $COMMON_NAME"
echo "  Valid for: $DAYS_VALID days"
echo "  Output directory: $CERT_DIR"
echo ""

# Create certificate directory
mkdir -p "$CERT_DIR"

# Generate private key
echo -e "${YELLOW}Generating private key...${NC}"
openssl genrsa -out "$CERT_DIR/key.pem" 2048

# Generate certificate signing request (CSR)
echo -e "${YELLOW}Generating certificate signing request...${NC}"
openssl req -new \
  -key "$CERT_DIR/key.pem" \
  -out "$CERT_DIR/csr.pem" \
  -subj "/C=$COUNTRY/ST=$STATE/L=$CITY/O=$ORG/CN=$COMMON_NAME"

# Generate self-signed certificate
echo -e "${YELLOW}Generating self-signed certificate...${NC}"
openssl x509 -req \
  -days $DAYS_VALID \
  -in "$CERT_DIR/csr.pem" \
  -signkey "$CERT_DIR/key.pem" \
  -out "$CERT_DIR/cert.pem" \
  -extfile <(printf "subjectAltName=DNS:$COMMON_NAME,DNS:*.$COMMON_NAME,IP:127.0.0.1")

# Clean up CSR
rm "$CERT_DIR/csr.pem"

echo ""
echo -e "${GREEN}✅ SSL certificates generated successfully!${NC}"
echo ""
echo -e "${YELLOW}Files created:${NC}"
echo "  Private Key: $CERT_DIR/key.pem"
echo "  Certificate: $CERT_DIR/cert.pem"
echo ""
echo -e "${YELLOW}Update your .env file:${NC}"
echo "  USE_HTTPS=true"
echo "  SSL_KEY_PATH=$CERT_DIR/key.pem"
echo "  SSL_CERT_PATH=$CERT_DIR/cert.pem"
echo ""
echo -e "${RED}⚠️  WARNING: Self-signed certificates are for development only!${NC}"
echo -e "${RED}   Use Let's Encrypt for production.${NC}"
echo ""

