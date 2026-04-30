# Funeral API Call Timing -- Your Answers Needed

For each API call below, describe **exactly when** it should fire during the `funeral_cover_tcs` and `funeral_fixed` application flows. Be as specific as you want -- include which step/section, what triggers it, whether it should debounce, etc.

---

## 1. PolicySectionCount

**What it does:** Checks which plans are still available (max policies reached or not).

**When should it fire?**

> This should be fired once the application is create or draft application is opened of a specific client. THis is to check what he already has. Here is the detal:
3.4	Policy Section Count
Return the policy count per product for a specific client.


3.4.1	Consumer Endpoint

Method: POST

Base URL:
https://api-q.nedsecure.co.za/nedbank2/qa 
URI:	/wealthservices/insurancereferencedata/v2/products/{REPLACE_PRODUCTCATEGORYID}/policysectioncounts?channelid=REPLACE_THIS_VALUE&version=REPLACE_THIS_VALUE




ChannelId:
•	10 = NedWebPortal
Version:
•	DEFAULT TO 1

ProductCategoryId:
•	FUN = FUNERAL

3.4.2	Consumer Request

{
  "id": "7711242238033920"
}

Response:
{
    "data": [
        {
            "accountType": "Funeral",    -- PRODUCT CATEGORY
            "policyType": [
                {
                    "section": "Individual R10 000",    -- PRODUCT DESCRIPTION
                    "sectionId": "1234",    -- EPC PRODUCT CODE
                    "existingCount": 0,    -- COUNT OF ACTIVE POLICIES
                    "maximumCount": 1    -- MAXIMUM NUMBER OF POLICIES ALLOWED
                }
            ]
        }
    ],
    "resultSet": {
        "resultCode": "R00",
        "resultDescription": "Success"
    }
}

---

## 2. CoverAmountRanges

**What it does:** Gets min/max cover amounts for dependent categories (Spouse, Child, Parent).

**When should it fire?**

> I believe the best is for when the dependent list opened and the selection of the dependant is made as you would need the categorytype. Get it?
3.2	Cover Amount Ranges
Return the cover amount for the dependent.

3.2.1	Consumer Endpoint

Method: POST
Base URL:
https://api-q.nedsecure.co.za/nedbank2/qa 
URI:	/wealthservices/insuranceclientsreferencedata/v2/products/REPLACE_PRODUCTID/coveramountranges
productid – path parameter
•	EPC Code (mandatory):1390 = FUNERAL

3.2.2	Consumer Request

{
    "CategoryType": [
        "Spouse"
    ],
    "mainMemberCoverAmount": 5000,
    "dependentAge": 34,
    "dependentsCount": 1
}

{
    "categoryType": [
        "FamilyPackage"    --CATERGORY
    ],
    "mainMemberCoverAmount": 5000,    --MAIN MEMBER COVER
    "dependentAge": 43,    --AGE OF DEPENDENT
    "dependentsCount": 1    --NUMBER OF DEPENDENTS ALLOWED FOR THE CATEGORYTYPE
}

categoryType (Category) options allowed:
•	Spouse
•	Child
•	Parent
•	Grandparent
•	Relatives
•	Sibling
•	Cousin
•	DomesticWorker
•	FamilyPackage

These are minimum and maximum cover amount and percentage applicable for each category based on the main member cover amount:
•	Cover amount will only be retuned when the “mainMemberCoverAmount” is equal to zero (0)
•	Examples:  
o	R1,000 and R40,000 will be returned as the minimum and maximum cover amount respectively when the mainMemberCoverAmount = 0 for the Child category.
o	R1,000 and R10,000 will be returned as the minimum and maximum cover amount respectively when the mainMemberCoverAmount = 0 for the cousin category.


Dependant categoryMinimum coverMaximum coverMain memberR5 000R100 000Spouse(s)R5 000Lower of 100% of main member's cover and R100 000Children*R1 000Lower of 100% of main member's cover and R40 000Parents/Parents-in-lawR2 000Lower of 50% of main member's cover and R37 000Grandparents/Grandparents-in-lawR2 000Lower of 50% of main member's cover and R20 000Aunts, uncles, nieces and nephews*R1 000Lower of 30% of main member's cover and R15 000Brothers and sisters*R1 000Lower of 30% of main member's cover and R20 000Cousins*R1 000Lower of 15% of main member's cover and R10 000Domestic workers (gardeners, house cleaners, au pairs)R2 000Lower of 100% of main member's cover and R15 000

FamilyPackage cover type cover amount limit:
•	Minimum cover: 1000.
•	Maximum cover: lower of 100% of main member’s cover and R40,000.
•	Error will be returned when the mainMemberCoverAmount = 0 for the FamilyPackage category.
* Main member must be covered for the FamilyPackage category.

Response:
{
    "data": [
        {
            "categoryType": "Spouse",    --CATEGORY
            "maxCoverAmount": 5000.0,    --MAXIMUM COVER AMOUNT ALLOWED
            "minCoverAmount": 5000.0    --MINIMUM COVER AMOUNT ALLOWED
        }
    ],
    "resultSet": {
        "resultCode": "R00",    --R00=SUCCESS, ANY OTHER VALUE IS A FAILURE
        "resultDescription": "Success"
    }
}


---

## 3. CoverAmountDetails

**What it does:** Gets client-specific cover limits based on their ID number.

**When should it fire?**

> This is also client specific, so we would need the client details like the ID number - which should already be available as the client is onboarded on NedAccess and now we are creating a product for the client. 

3.3	Cover Amount Details

Return the cover amount allowed for a client based for a specific product.


3.3.1	Consumer Endpoint

Method: POST

Base URL:
https://api-q.nedsecure.co.za/nedbank2/qa 
URI:	/wealthservices/insuranceclientsreferencedata/v2/products/REPLACE_PRODUCTID/coveramountdetails 

Productid – path parameter
•	EPC Code (mandatory):1390 = BYO

3.3.2	Consumer Request

Pass client Id number

Request:

["{idnumber}"]

Response:

{
    "data": [
        {
            "identificationnumber": "xxxx",
            "allowedcoveramountdetails": {
                "existingcoveramount": 100000,
                "allowedcoveramount": 900000,
                "maxallowedcoveramount": 1000000,
                "minallowedcoveramount": 100000
            }
        }
    ],
    "resultSet": {
        "resultCode": "R00",
        "resultDescription": "SUCCESS"
    }
}



---

## 4. MaximumDependents

**What it does:** Returns the max number of dependants allowed for the selected plan.

**When should it fire?**

> (your answer here)

---

## 5. DependentList

**What it does:** Validates a dependent entry (age/gender/relationship rules).

**When should it fire?**

> This is when the dependant section is opened - so there is a smal counter currently on the form definition for max of 29 and this is the value that must be replaced by whatever the reponse is:

3.1	Maximum Dependents
Return the maximum dependents allowed to be added on the application.

3.1.1	Consumer Endpoint

Method: GET
Base URL:
https://api-q.nedsecure.co.za/nedbank2/qa 
URI:	/wealthservices/insuranceclientsreferencedata/v2/products/{ProductId}/maximumdependents?isMMCovered=true 
	ProductId = 1390 (BYO-BuildYourOwn)
3.1.2	Consumer Request

isMMCovered = query parameters will determine the number of dependents returned:
•	isMMCovered = false, return 14 
•	isMMCovered = true, return 29

productid – path parameter

3.1.3	Consumer Response
ismmcovered=false
{
    "data": 14,    --number of depenedant
    "resultSet": {
        "resultCode": "R00",    --R00 SUCCESS, any other value is a failure
        "resultDescription": "SUCCESS"
    }
}

ismmcovered=true
{
    "data": 29,    --number of depenedant
    "resultSet": {
        "resultCode": "R00",    --R00 SUCCESS, any other value is a failure
        "resultDescription": "SUCCESS"
    }
}



---

## 6. GetBanks

**What it does:** Fetches the list of banks for the payment/debit order section.

**When should it fire?**

> When we get to the Payment section - debit order details - but I do not know if we should have this as the current banking details are setup to use the drop down values in the database. So let's skip this for now. 

---

## 7. GenerateQuote

**What it does:** Gets the official premium amount and quote reference number from Nedbank.

**When should it fire?**

> Should be called at the review quote section. This one is not yet ready from the client side but get it ready on our side. 
3.6	Generate Quote
Returns premium based on details captured by the client.

3.6.1	Consumer Endpoint

Method: POST

Base URL:
https://api-q.nedsecure.co.za/nedbank2/qa   
URI:	
/wealthmanagement/lifeinsurancepolicyadmin/products/v4/policies/{productcode}

Productid – path parameter
•	EPC Code (mandatory):1390 = FUNERAL


3.6.2	Consumer Request

{
	"oLifE": [
		{
			"Holding": [
				{
					"Arrangement": [
						{
							"ArrType": {
								"value": "NEDBANK", --INDICATES WHETHER THE QUOTE IS BASED ON DEBITTING A NEDBANK ACCOUNT so might need to move the banking details section to before the quote is generated. (1=NEDBANK AND 2=NON-NEDBANK)
								"tc": 1 --INDICATES WHETHER THE QUOTE IS BASED ON DEBITTING A NEDBANK ACCOUNT (1=NEDBANK AND 2=NON-NEDBANK)
							}
						}
					],
					"Policy": [
						{
							"CarrierAdminSystem": "TCS_BaNCS", --SERVICE PROVIDER (MATCH CASING)
							"ProductCode": "1390", --ENTERPRISE PRODUCT CATALOGUE (EPC) CODE FOR FUNERAL (BYO)
							"PolNumber": "string", --POLICY NUMBER
							"ProductVersionCode": "1", --HARDCODE PRODUCT VERSION 
							"PaymentMode": { --PREMIUM FREQUENCY
								"value": "OLI_PAYMODE_MNTHLY", --NUM VALUE FOR PREMIUM FREQUENCY (DEFAULT TO 1 OLI_PAYMODE_MNTHLY)
								"tc": 1
							},
							"Life": {
								"Coverage": [
									{
										"LifeCovTypeCode": {
											"value": "OLI_COVTYPE_FUNEXP", --HARDCODE ENUM VALUE TO INDICATE FUNERAL BENEFIT -- 28 = OLI_COVTYPE_FUNEXP = FUNR
											"tc": 28 --HARDCODE ENUM CODE TO INDICATE FUNERAL BENEFIT
										},
										"BenefitIndex": 0, --COVER INCREASE (IF APPLICIABLE)
										"BenefitPeriod": {
											"value": "string" --COVER TERM (IF APPLICIABLE)
										},
										"CurrentAmt": 5000, --COVER / BENEFIT AMOUNT
										"LifeParticipant": [
											{
												"FaceAmt": 0, --COVER AMOUNT PER LIFE (IF APPLICIABLE)
												"id": "XXXX" -- LIFE IDENTIFIER (IF APPLICIABLE) 
											}
										],
										"id": "MAINMEMBER" --MEMBER IDENTIFIER
									},
									{
										"LifeCovTypeCode": {
											"value": OLI_COVTYPE_FUNFAMSUP --HARDCODE ENUM VALUE TO INDICATE FAMILY SUPPORTER BENEFIT
											"tc": 501 --HARDCODE ENUM CODE TO INDICATE FAMILY SUPPORTER BENEFIT
										},
										"BenefitIndex": 0, --COVER INCREASE (IF APPLICIABLE)
										"BenefitPeriod": {
											"value": "string" --COVER TERM (OPTIONS = 3, 6, 9, 12 - PERIOD IN MONTHS)
										},
										"CurrentAmt": 5000, --COVER / BENEFIT AMOUNT
										"LifeParticipant": [
											{
												"FaceAmt": 0, --COVER AMOUNT PER LIFE (IF APPLICIABLE)
												"id": "XXXX" -- LIFE IDENTIFIER (IF APPLICIABLE) 
											}
										],
										"id": "MAINMEMBER" --MEMBER IDENTIFIER
									},
									{
										"LifeCovTypeCode": {
											"value": OLI_COVTYPE_FAMCB --HARDCODE ENUM VALUE TO INDICATE CASH BACK BENEFIT
											"tc": 502 --HARDCODE ENUM CODE TO INDICATE CASH BACK BENEFIT
										},
										"BenefitIndex": 0, --COVER INCREASE (IF APPLICIABLE)
										"BenefitPeriod": {
											"value": "string" --COVER TERM (OPTIONS = 3 - PERIOD IN YEARS)
										},
										"CurrentAmt": 5000, --COVER / BENEFIT AMOUNT
										"LifeParticipant": [
											{
												"FaceAmt": 0, --COVER AMOUNT PER LIFE (IF APPLICIABLE)
												"id": "XXXX" -- LIFE IDENTIFIER (IF APPLICIABLE) 
											}
										],
										"id": "MAINMEMBER" --MEMBER IDENTIFIER
									},
									{
										"LifeCovTypeCode": {
											"value": OLI_COVTYPE_FAMILYINC --HARDCODE ENUM VALUE TO INDICATE FAMILY PACKAGE BENEFIT
											"tc": 25 --HARDCODE ENUM CODE TO INDICATE  FAMILY PACKAGE BENEFIT
										},
										"BenefitIndex": 0, --COVER INCREASE (IF APPLICIABLE)
										"BenefitPeriod": {
											"value": "string" --COVER TERM (IF APPLICIABLE)
										},
										"CurrentAmt": 5000, --COVER / BENEFIT AMOUNT
										"LifeParticipant": [
											{
												"FaceAmt": 0, --NOT REQUIRED
												"id": "IMMPCKLIFE1" -- LIFE IDENTIFIER  
											},
											{
												"FaceAmt": 0, --NOT REQUIRED
												"id": "IMMPCKLIFE2" -- LIFE IDENTIFIER
											}
										],
										"id": "MAINMEMBER" --MEMBER IDENTIFIER
									},
									{
										"LifeCovTypeCode": {
											"value": OLI_COVTYPE_WAIVERDEATH --HARDCODE ENUM VALUE TO INDICATE WAIVER OF PREMIUM BENEFIT
											"tc": 40 --HARDCODE ENUM CODE TO INDICATE WAIVER OF PREMIUM BENEFIT
										},
										"BenefitIndex": 0, --COVER INCREASE (IF APPLICIABLE)
										"BenefitPeriod": {
											"value": "string" --COVER TERM (OPTIONS = 12, 24 - PERIOD IN MONTHS)
										},
										"CurrentAmt": 5000, --COVER / BENEFIT AMOUNT
										"LifeParticipant": [
											{
												"FaceAmt": 0, --COVER AMOUNT PER LIFE (IF APPLICIABLE)
												"id": "XXXX" -- LIFE IDENTIFIER (IF APPLICIABLE) 
											}
										],
										"id": "MAINMEMBER" --MEMBER IDENTIFIER
									},
									{
										"LifeCovTypeCode": {
											"value": "OLI_COVTYPE_FUNEXP", --ENUM VALUE TO INDICATE FUNERAL BENEFIT
											"tc": 28 --ENUM CODE TO INDICATE FUNERAL BENEFIT
										},
										"BenefitIndex": 0, --COVER INCREASE (IF APPLICIABLE)
										"BenefitPeriod": {
											"value": "string" --COVER TERM (IF APPLICIABLE)
										},
										"CurrentAmt": 2000, --COVER / BENEFIT AMOUNT
										"LifeParticipant": [
											{
												"FaceAmt": 0, --COVER AMOUNT PER LIFE (IF APPLICIABLE)
												"id": "XXXX" -- LIFE IDENTIFIER (IF APPLICIABLE) 
											}
										],
										"id": "DEPENDENT1" --MEMBER IDENTIFIER
									}
								]
							},
							"RequirementInfo": [
								{
									"FulfilledDate": "2024-04-10"  --APPLICATION DATE (CURRENT DATE)
								}
							],
							"ApplicationInfo": {
								"PrefLanguage": {
									"value": "OLI_LANG_ENGLISH",  --PREFFERED LANGUAGE
									"tc": 9
								},
								"DistributionChannelCode": "MONEYAPP", --CHANNELID (OPTIONS ARE MONEYAPP, ONLINEB)
								"UserCode": "string"  --ADVISER CODE (ECLIPSE)
							}
						}
					]
				}
			],
			"Party": [
				{
					"GovtID": "7705195296089", --RSA ID NUMBER OF MAIN MEMBER
					"GovtIDTC": {
						"value": "OLI_GOVTID_IDNUM", --HARDCODE ENUM VALUE FOR ID NUMBER (DEFAULT TO 25 OLI_GOVTID_IDNUM)
						"tc": 25 --HARDCODE ENUM CODE FOR ID NUMBER
					},
					"IDReferenceNo": [
						"191698889500" --CIS/EPN NUMBER OF MAIN MEMBER
					],
					"IDReferenceType": [						{
							"value": "OLI_IDREFTYPE_CUSTNUM", --HARDCODE ENUM VALUE FOR CIS NUMBER (DEFAULT TO 35 OLI_IDREFTYPE_CUSTNUM)
							"tc": 35 --HARDCODE ENUM CODE FOR CIS NUMBER
						}
					],
					"PrefComm": {
						"tc": 3,
						"value": "OLI_PREFCOMM_EMAIL"  --PREFFERED COMMUNICATION
					},
					"EMailAddress": [
						{
							"EMailType": {
								"tc": 5, --HARDCODE ENUM CODE FOR EMAIL ADDRESS
								"value": "OLI_EMAIL_PRIMARY" --HARDCODE ENUM VALUE FOR EMAIL ADDRESS
							},
							"AddrLine": "brij@yahoo.com" --EMAIL ADDRESS
						}
					],
					"Person": {
						"FirstName": "Coenraad",
						"LastName": "Bezuidenhout",
						"Initials": "C",
						"Title": "Mr",
						"Gender": {
							"value": "OLI_GENDER_MALE", --ENUM VALUE FOR GENDER (2 OLI_GENDER_FEMALE, 1 OLI_GENDER_MALE)
							"tc": 1 --ENUM CODE FOR GENDER
						},
						"BirthDate": "1977-05-19",
						"Age": 44,
						"SmokerStat": { --SMOKER STATUS
							"value": "OLI_TOBACCO_NEVER",
							"tc": 1
						},
						"HighestEducationLevel": { --EDUCATION
							"tc": 2,
							"value": "OLI_EDULEVEL_MATRIC"
						},
						"Occupation": "string", --OCCUPATION
						"MarStat": {
							"value": "string", --MARITAL STATUS
							"tc": 0
						}
						"NetIncomeAmt": 0 --HARDCODE MONTHLY INCOME TO ZERO (0)
					},
					"Phone": [
						{
							"PhoneTypeCode": {
								"value": "OLI_PHONETYPE_PRIMARY", --HARDCODE ENUM CODE FOR PRIMARY CONTACT NUMBER (MOBILE)
								"tc": 26 --HARDCODE ENUM CODE FOR PRIMARY CONTACT NUMBER (MOBILE)
							},
							"PhoneValue": "+27990843560" --CONTACT NUMBER
						}
					],
					"id": "MAINMEMBER" --ID MUST MATCH COVERAGE AND RELATION ID
				},
				{
					"GovtID": "7005195296089", --RSA ID NUMBER OF DEPENDENT
					"GovtIDTC": {
						"value": "OLI_GOVTID_IDNUM", --HARDCODE ENUM VALUE FOR ID NUMBER (DEFAULT TO 25 OLI_GOVTID_IDNUM)
						"tc": 25 --HARDCODE ENUM CODE FOR ID NUMBER
					},
					"IDReferenceNo": [],
					"IDReferenceType": [],
					"Person": {
						"FirstName": "Joe",
						"LastName": "Smith",
						"Initials": "J",
						"Title": "Mr",
						"Gender": {
							"value": "OLI_GENDER_MALE", --ENUM VALUE FOR GENDER (2 OLI_GENDER_FEMALE, 1 OLI_GENDER_MALE)
							"tc": 1 --ENUM CODE FOR GENDER
						},
						"BirthDate": "1977-05-19",
						"Age": 44,
						"SmokerStat": { --SMOKER STATUS
							"value": "OLI_TOBACCO_NEVER",
							"tc": 1
						},
						"HighestEducationLevel": { --EDUCATION
							"tc": 2,
							"value": "OLI_EDULEVEL_MATRIC"
						}
						"NetIncomeAmt": 0 --HARDCODE MONTHLY INCOME TO ZERO (0)
					},
					"id": "DEPENDENT1" --ID MUST MATCH COVERAGE AND RELATION ID
				}
			],
			"Relation": [
				{
					"id": "MAINMEMBER", --ID VALUE MUST MATCH THE ID VALUE OF THE PARTY AND COVERAGE OBJECT (API WILL FAIL IF IT DOES NOT MATCH)
					"RelationDescription": {
						"tc": 91, --HARDCODE ENUM CODE TO INDICATE MAIN MEMBER
						"value": "OLI_RELDESC_SELF" --HARDCODE ENUM VALUE TO INDICATE MAIN MEMBER (DEFAULT TO 91 OLI_RELDESC_SELF)
					},
					"RelationRoleCode": {
						"tc": 8, --HARDCODE ENUM CODE TO INDICATE OWNER ROLE
						"value": "OLI_REL_OWNER" --HARDCODE ENUM VALUE TO INDICATE OWNER ROLE (DEFAULT TO 8 OLI_REL_OWNER)
					}
				},
				{
					"id": "DEPENDENT1", --ID VALUE MUST MATCH THE ID VALUE OF THE PARTY AND COVERAGE OBJECT (API WILL FAIL IF IT DOES NOT MATCH)
					"RelationDescription": {
						"tc": 1000000006,
						"value": "COMMON-LAW PARTNER"
					},
					"RelationRoleCode": {
						"tc": 40, --HARDCODE ENUM CODE TO INDICATE DEPENDENT ROLE
						"value": "SPOUSE" --FUNERAL PRODUCTS: PASS THE DEPENDENT CATEGORY. ANY OTHER PRODUCT: HARDCODE ENUM VALUE "OLI_REL_DEPENDENT" TO INDICATE DEPENDENT ROLE
					}
				}
			],
			"FormInstance": [
				{
					"FormResponse": [
						{
							"QuestionNumber": "15",
							"QuestionText": "WaitingPeriod",
							"ResponseCode": 0,
							"ResponseData": "2",
							"ResponseText": "Yes"
						}
					]
				}
			]
		}
	]
}

Response:
{
	"resultSet": {
		"resultCode": "R00",
		"resultDescription": "SUCCESS"
	},
	"oLife": [
		{
			"holding": [
				{
					"policy": [
						{
							"paymentAmt": 137.59, --NET PREMIUM (PREMIUM INCLUDING ADMIN FEE LESS DISCOUNTS)
							"minPremiumInitialAmt": 152.87,  -GROSS PREMIUM (PREMIUM EXCLUDING ADMIN AND DISCOUNTS)
							"life": {
								"coverage": [ --COVERAGE PER LIFE
									{
										"paymentMode": {
											"value": "OLI_PAYMODE_MNTHLY",
											"tc": 4
										},
										"LifeCovTypeCode": {
											"value": "OLI_COVTYPE_FUNEXP", --HARDCODE ENUM VALUE TO INDICATE FUNERAL BENEFIT
											"tc": 28 --HARDCODE ENUM CODE TO INDICATE FUNERAL BENEFIT
										},
										"BenefitIndex": 0, --HARDCODE COVER INCREASE TO ZERO (0)
										"currentAmt": 5000, --COVER / BENEFIT AMOUNT
										"modalPremAmt": 0, --HARDCODE PREMIUM PER COVER / BENEFIT AMOUNT TO ZERO (0)
										"lifeParticipant": [
											{
												"faceAmt": 0,
												"totMonthlyPremAmt": 0,
												"id": "string"
											}
										],
										"id": "MAINMEMBER" --LIFE IDENTIFIER
									}
								]
							},
							"applicationInfo": {
								"trackingID": "42161752652338564" --TRACKING ID
							}
						}
					],
					"integrator": [
						{
							"integratorType": {
								"value": "OLI_INTEGRATOR_UPFRONT", --DISCOUNT IDENTIFIER
								"tc": 1
							},
							"integratorAmt": 15.28, --DISCOUNT AMOUNT
							"integratorPct": 10 --DISCOUNT PERCENTAGE
						}
					]
				}
			],
			"policyProduct": [
				{
					"feeType": {
						"value": "OLI_FEE_ADMINISTRATION", --FEE IDENTIFIER
						"tc": 2
					},
					"feeAmt": 0 --FEE AMOUNT
				}
			]
		}
	]
}
---

## 8. TrackConsent

**What it does:** Records the client's consent (e.g. quote consent) with Nedbank.

**When should it fire?**

> Also one that is not ready yet but needs to be in for once it is ready from the client side. This must fire before we run the quote generation. 

3.11	Track Consent
Store the client consent for Nedbank to process their personal information.

3.11.1	Consumer Endpoint

Method: PUT

Base URL:
https://api-q.nedsecure.co.za/nedbank2/qa   
URI:	
/wealthservices/insurancereferencedata/v2/products/REPLACE_PRODUCTID/education/consents/REPLACE_TYPE?channelid=REPLACE_THIS_VALUE&version=REPLACE_THIS_VALUE

3.11.2	Consumer Request
{
    "uid": "",    --TRANSACTION ID (FRONT END TO PASS A UNIQUE IDENTIFIER FOR THE TRANSACTION)
    "id": "",    --CLIENT UNIQUE IDENTIFIER
    "details": "DEVICE MODEL \"APPLE/SAMSUNG\" | MONEYAPP VERSION"    --device details -> MONEYAPP to populate property with value e.g. device name | app version number). ONLINE BANKING (WEB PLATFORM) to populate property with value "WEB"
}

Respones:
{
    "resultSet": {
        "resultCode": "R00",
        "resultDescription": "SUCCESS"
    }
}

---

## 9. IssuePolicy

**What it does:** Issues the actual policy with Nedbank. Returns policy number or rejection.

**When should it fire?**

> Once the application is submitted and this might require an asynch job which submits the application and tries to issue the policy based on the below. then if there are errors. the application must go back for correcttions maybe and then with the errors displayed to the user. 
3.7	Issue Policy

3.7.1	Consumer Endpoint

Method: POST

Base URL:
https://api-q.nedsecure.co.za/nedbank2/qa   
URI:	
/wealthmanagement/lifeinsurancequote/products/v4/quotes/{productcode}

REQUEST:
Productid – path parameter
•	EPC Code (mandatory):1390 = FUNERAL
{
	"oLifE": [
		{
			"Holding": [
				{
					"Banking": {
						"BankBranchName": "198765", --BRANCH CODE
						"BankName": "NEDBANK", --BANK NAME
						"AccountNumber": "2010260538", --ACCOUNT NUMBER
						"BankAcctType": {
							"tc": 1, --ENUM CODE FOR ACCOUNT TYPE
							"value": "OLI_BANKACCT_SAVINGS" --ENUM VALUE FOR ACCOUNT TYPE
						},
						"id": "BANKINGDETAILS" --STATIC
					},
					"Arrangement": [
						{
							"DayOfMonth": 0 --DEBIT DATE OF THE MONTH
						}
					],
					"Policy": [
						{
							"CarrierAdminSystem": "TCS_BaNCS", --SERVICE PROVIDER (MATCH CASING)
							"EffDate": "2024-05-01", --START DATE OF POLICY (DATE CAPTURED ON THE PAYMENT SCREEN)
							"RequirementInfo": [
								{
									"FulfilledDate": "2024-04-10"  --APPLICATION DATE (CURRENT DATE)
								}
							],
							"ApplicationInfo": {
								"TrackingID": "", --TRACKING ID
								"DistributionChannelCode": "MONEYAPP" --CHANNELID (OPTIONS ARE MONEYAPP, ONLINEB)
							}
						}
					]
				}
			],
			"Party": [
				{
					"GovtID": "7705195296089", --RSA ID NUMBER OF MAIN MEMBER
					"GovtIDTC": {
						"value": "OLI_GOVTID_IDNUM", --HARDCODE ENUM VALUE FOR ID NUMBER (DEFAULT TO 25 OLI_GOVTID_IDNUM)
						"tc": 25 --HARDCODE ENUM CODE FOR ID NUMBER
					},
					"IDReferenceNo": [
						"191698889500" --CIS NUMBER OF MAIN MEMBER
					],
					"IDReferenceType": [						{
							"value": "OLI_IDREFTYPE_CUSTNUM", --HARDCODE ENUM VALUE FOR CIS NUMBER (DEFAULT TO 35 OLI_IDREFTYPE_CUSTNUM)
							"tc": 35 --HARDCODE ENUM CODE FOR CIS NUMBER
						}
					],
					"EMailAddress": [
						{
							"EMailType": {
								"tc": 5, --HARDCODE ENUM CODE FOR EMAIL ADDRESS
								"value": "OLI_EMAIL_PRIMARY" --HARDCODE ENUM VALUE FOR EMAIL ADDRESS
							},
							"AddrLine": "brij@yahoo.com" --EMAIL ADDRESS
						}
					],
					"Person": {},
					"id": "MAINMEMBER" --ID MUST MATCH COVERAGE AND RELATION ID
				},
				{
					"GovtID": "8705195296089", --RSA ID NUMBER OF DEPENDENT
					"GovtIDTC": {
						"value": "OLI_GOVTID_IDNUM", --HARDCODE ENUM VALUE FOR ID NUMBER (DEFAULT TO 25 OLI_GOVTID_IDNUM)
						"tc": 25 --HARDCODE ENUM CODE FOR ID NUMBER
					},
					"IDReferenceNo": [],
					"IDReferenceType": [],
					"Person": {
						"FirstName": "Corn",
						"LastName": "Bread",
						"Initials": "C",
						"Title": "Mr",
						"Gender": {
							"value": "OLI_GENDER_MALE", --ENUM VALUE FOR GENDER (2 OLI_GENDER_FEMALE, 1 OLI_GENDER_MALE)
							"tc": 1 --ENUM CODE FOR GENDER
						},
						"BirthDate": "1977-05-19",
						"Age": 37,
						"NetIncomeAmt": 0
					},
					"id": "BENEFICIARY" --ID MUST MATCH COVERAGE AND RELATION ID
				},
				{
					"GovtID": "7705195296089", --RSA ID NUMBER OF MAIN MEMBER
					"GovtIDTC": {
						"value": "OLI_GOVTID_IDNUM", --HARDCODE ENUM VALUE FOR ID NUMBER (DEFAULT TO 25 OLI_GOVTID_IDNUM)
						"tc": 25 --HARDCODE ENUM CODE FOR ID NUMBER
					},
					"IDReferenceNo": [],
					"IDReferenceType": [],
					"Person": {
						"FirstName": "Coenraad",
						"LastName": "Bezuidenhout",
						"Initials": "C",
						"Title": "Mr",
						"Gender": {
							"value": "OLI_GENDER_MALE", --ENUM VALUE FOR GENDER (2 OLI_GENDER_FEMALE, 1 OLI_GENDER_MALE)
							"tc": 1 --ENUM CODE FOR GENDER
						},
						"BirthDate": "1977-05-19",
						"Age": 44,
						"NetIncomeAmt": 0
					},
					"id": "ACCOUNTHOLDER"
				}
			],
			"Relation": [
				{
					"id": "MAINMEMBER", --ID VALUE MUST MATCH THE ID VALUE OF THE PARTY AND COVERAGE OBJECT (API WILL FAIL IF IT DOES NOT MATCH)
					"RelationDescription": {
						"tc": 91, --HARDCODE ENUM CODE TO INDICATE MAIN MEMBER
						"value": "OLI_RELDESC_SELF" --HARDCODE ENUM VALUE TO INDICATE MAIN MEMBER (DEFAULT TO 91 OLI_RELDESC_SELF)
					},
					"RelationRoleCode": {
						"tc": 8, --HARDCODE ENUM CODE TO INDICATE OWNER ROLE
						"value": "OLI_REL_OWNER" --HARDCODE ENUM VALUE TO INDICATE OWNER ROLE (DEFAULT TO 8 OLI_REL_OWNER)
					}
				},
				{
					"id": "BENEFICIARY", --ID VALUE MUST MATCH THE ID VALUE OF THE PARTY OBJECT (API WILL FAIL IF IT DOES NOT MATCH)
					"RelationDescription": {
						"tc": 4,
						"value": "" 
					},
					"RelationRoleCode": {
						"tc": 34, --HARDCODE ENUM CODE TO INDICATE BENEFICIARY ROLE
						"value": "OLI_REL_BENEFICIARY" --HARDCODE ENUM VALUE TO INDICATE BENEFICIARY ROLE
					}
				},
				{
					"id": "ACCOUNTHOLDER", --ID VALUE MUST MATCH THE ID VALUE OF THE PARTY OBJECT (API WILL FAIL IF IT DOES NOT MATCH)
					"RelationDescription": {
						"tc": 91, --HARDCODE ENUM CODE TO INDICATE MAIN MEMBER
						"value": "OLI_RELDESC_SELF" --HARDCODE ENUM VALUE TO INDICATE MAIN MEMBER (DEFAULT TO 91 OLI_RELDESC_SELF)
					},
					"RelationRoleCode": {
						"tc": 31, --HARDCODE ENUM CODE TO INDICATE PREMIUM PAYER ROLE
						"value": "OLI_REL_PAYER" --HARDCODE ENUM VALUE TO INDICATE PREMIUM PAYER ROLE
					}
				}
			],
			"FormInstance": [
				{
					"FormResponse": [
						{
							"QuestionNumber": "15",
							"QuestionText": "WaitingPeriod",
							"ResponseCode": 0,
							"ResponseData": "2",
							"ResponseText": "Yes"
						},
						{
							"QuestionNumber": "1",
							"QuestionText": "FnaIdentityDisclosure",
							"ResponseCode": 0,
							"ResponseData": "2",
							"ResponseText": "Yes"
						}
					]
				}
			]
		}
	]
}

Response:
{
	"resultSet": {
		"resultCode": "R00",
		"resultDescription": "SUCCESS"
	}
}

---

## 10. RejectionReasons

**What it does:** Fetches the list of rejection reason codes and descriptions (for display if policy is rejected).

**When should it fire?**

> If the application is cancelled these options must be selected in the frontend. 
3.8	Rejected Reasons

3.8.1	Consumer Endpoint

Method: GET

Base URL:
https://api-q.nedsecure.co.za/nedbank2/qa   
URI:	
/wealthservices/insurancereferencedata/v2/products/REPLACE_FEATURETYPE/rejectionreasons?channelid=REPLACE_THIS_VALUE&version=REPLACE_THIS_VALUE

3.8.2	Consumer Request
Path parameter:
o	featureType
	1 = Application
Query parameters (optional):
	Version – Default to 1
	ChannelId- 10 (NedWebPortal)

{
	"data": [
		{
			"reasonId": "67",
			"reasonMessage": "It's too expensive"
		},
		{
			"reasonId": "68",
			"reasonMessage": "There isn't enough cover"
		},
		{
			"reasonId": "74",
			"reasonMessage": "I need more information"
		},
		{
			"reasonId": "75",
			"reasonMessage": "I didn't understand the process"
		},
		{
			"reasonId": "78",
			"reasonMessage": "I want to speak to an advisor"
		},
		{
			"reasonId": "2147483647",
			"reasonMessage": "Other"
		}
	],
	"resultSet": {
		"resultCode": "R00",
		"resultDescription": "Success"
	}
}

---

## 11. EducationContent

**What it does:** Fetches educational/informational content about the product.

**When should it fire?**

> At the start of the application form:
Returns the education content to be displayed on the Front-End screen.

3.10.1	Consumer Endpoint

Method: GET

Base URL:
https://api-q.nedsecure.co.za/nedbank2/qa   
URI:	
/wealthservices/insurancereferencedata/v2/products/REPLACE_PRODUCTID/education/educationtypes/REPLACE_TYPE?channelid=REPLACE_THIS_VALUE&version=REPLACE_THIS_VALUE

3.10.2	Consumer Request
Based on Namibia TenantCode return the education content.

Path parameters: 
•	productcode = EPC code-1390
•	type = quote

Query parameter:
	Version – Default to 1
	ChannelId- 10 (NedWebPortal)
Request:
========

GET:
====
path parameters: 
- productcode 
- type (quote / claims)

query parameter:
- channelid (1 = MA, 2 = OB)
- version (1)

Response:
{
	"data": {
		"identifier": "Education",
		"title": "Build your own package",
		"subtitle": "Cover amount",
		"description": "Cover of up to R100 000",
		"feature": {
			"title": "Key benefits:",
			"linkText": "",
			"linkContent": false, --TRUE OR FALSE = INDICATOR FOR DETERMINING IF CONTENT WILL BE STATICALLY CONFIGURED ON THE FRONT-END OR DRIVEN FROM THE API WHEN THE CLIENT SELECTS THE LINK SPECIFIED IN THE VALUE OF THE LINKTEXT PROPERTY. FALSE = CONTENT CONFIGURED STATICALLY ON THE FRONT-END, TRUE = CONTENT DRIVEN FROM THE API WITH CONTENT POPULATED FROM THE "ITEMS" ARRAY OBJECT.
			"linkContentId": "",
			"linkContentUrl": "",
			"items": [
				"Immediate cover for accidental death.",
				"Cover for up to 29 dependants.",
				"1 x month free cover if you pay 11 full premiums in a row.",
				"Discount of up to 10% on your premiums in advance."
			]
		},
		"consent": {
			"title": "I consent to Nedbank processing my personal information.",
			"linkText": "personal information",
			"linkContent": true,  --TRUE = CONTENT DRIVEN FROM THE API WITH CONTENT POPULATED FROM THE "ITEMS" ARRAY OBJECT.
			"linkContentId": "",
			"linkContentUrl": "",
			"items": [
				"My personal information will be shared with Nedbank Insurance and I understand that the information collected from me or from third parties are processed, transferred and stored in a secure manner."
			]
		},
		"note": {
			"title": "",
			"linkText": "",
			"linkContent": false,
			"linkContentId": "",
			"linkContentUrl": "",
			"items": []
		},
		"linkFeature": {
			"title": "",
			"linkText": "",
			"linkContent": false,
			"linkContentId": "",
			"linkContentUrl": "",
			"items": []
		},
		"button": {
			"title": "Let's get started"
		}
	},
	"resultSet": {
		"resultCode": "R00",  --R00 = SUCCESS, ANY OTHER VALUE IS A FAILURE
		"resultDescription": "SUCCESS"
	}
}

---

## General Notes

Add any general rules or constraints here (e.g. "no API calls while the user is typing", "all calls must be one-shot not reactive", etc.):

> Final remarks - Be careful - I know I gave you a lot of endpoints but do not hard code these in the form. Just make sure that the endpoints are called correctly from the configs we already have in the database. stuff like headers and base URLs - GET IT?

Also break down your tasks carefully as this is a lot!!!!!
