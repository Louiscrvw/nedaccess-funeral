import { AppDataSource } from '../config/typeorm.ops';

const FUNERAL_COVER_TEMPLATE = `<!DOCTYPE html>
<html>
<head>
  <meta charset="UTF-8">
  <style>
    body {
      font-family: 'Arial', sans-serif;
      padding: 40px;
      line-height: 1.6;
      color: #333;
    }
    .header {
      text-align: center;
      margin-bottom: 30px;
      border-bottom: 3px solid #2c3e50;
      padding-bottom: 20px;
    }
    .header h1 {
      color: #2c3e50;
      margin: 0 0 10px 0;
    }
    .header p {
      margin: 5px 0;
      color: #7f8c8d;
    }
    .section {
      margin: 30px 0;
    }
    .section h3 {
      background: #ecf0f1;
      padding: 10px 15px;
      margin: 20px 0 15px 0;
      border-left: 4px solid #3498db;
    }
    .info-grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 15px;
      margin: 15px 0;
    }
    .info-item {
      padding: 10px;
      background: #f9f9f9;
      border-radius: 4px;
    }
    .info-label {
      font-weight: 600;
      color: #555;
      font-size: 12px;
      text-transform: uppercase;
    }
    .info-value {
      margin-top: 5px;
      font-size: 14px;
    }
    .signature-box {
      border: 2px solid #bdc3c7;
      padding: 20px;
      margin: 20px 0;
      border-radius: 8px;
      background: #ffffff;
    }
    .signature-box h4 {
      margin: 0 0 15px 0;
      color: #2c3e50;
    }
    .signature-image {
      max-width: 400px;
      border-bottom: 2px solid #2c3e50;
      display: block;
      margin: 10px 0;
    }
    .signature-date {
      margin-top: 10px;
      font-size: 14px;
      color: #7f8c8d;
    }
    .declaration-text {
      background: #f8f9fa;
      padding: 20px;
      border-left: 4px solid #3498db;
      margin: 20px 0;
      font-size: 13px;
      line-height: 1.8;
    }
    .footer {
      margin-top: 50px;
      padding-top: 20px;
      border-top: 1px solid #ddd;
      font-size: 11px;
      color: #95a5a6;
      text-align: center;
    }
    table {
      width: 100%;
      border-collapse: collapse;
      margin: 15px 0;
    }
    table td {
      padding: 8px;
      border-bottom: 1px solid #ecf0f1;
    }
    table td:first-child {
      font-weight: 600;
      color: #555;
      width: 40%;
    }
    /* CAR-specific styles */
    .car-page {
      page-break-before: always;
      margin-top: 50px;
    }
    .car-logo {
      display: block;
      width: 120px;
      height: auto;
      margin-bottom: 20px;
    }
    .car-header {
      text-align: right;
      font-size: 14px;
      margin-bottom: 25px;
      clear: both;
    }
    .car-section-title {
      font-size: 12px;
      margin-top: 25px;
      border-bottom: 2px solid #000;
      padding-bottom: 4px;
    }
    .car-row {
      display: grid;
      grid-template-columns: 1fr 2fr;
      gap: 10px;
      margin-top: 12px;
    }
    .car-line {
      border-bottom: 1px dotted #000;
      min-height: 16px;
    }
    .car-checkbox-group {
      display: flex;
      gap: 30px;
      margin-top: 12px;
    }
    .car-table {
      width: 100%;
      border-collapse: collapse;
      margin-top: 15px;
    }
    .car-table, .car-table th, .car-table td {
      border: 1px solid #000;
    }
    .car-table th, .car-table td {
      padding: 6px;
      min-height: 30px;
      vertical-align: top;
    }
    .car-signature-line {
      border-bottom: 1px solid #000;
      width: 250px;
      margin-top: 40px;
    }
    .page-break {
      page-break-before: always;
    }
  </style>
</head>
<body>
  <div class="header">
    <h1>{{application.productName}}</h1>
    <h2>Application Declaration & Signature Document</h2>
    <p><strong>Application ID:</strong> {{application.id}}</p>
    <p><strong>Policy Number:</strong> {{application.policyNumber}}</p>
    <p><strong>Submitted:</strong> {{application.submittedAt}}</p>
    <p><strong>Status:</strong> {{application.status}}</p>
  </div>

  <div class="section">
    <h3>Main Insured Information</h3>
    <div class="info-grid">
      <div class="info-item">
        <div class="info-label">Full Name</div>
        <div class="info-value">{{applicant.identity_title}} {{applicant.identity_first_name}} {{applicant.identity_last_name}}</div>
      </div>
      <div class="info-item">
        <div class="info-label">ID/Passport Number</div>
        <div class="info-value">{{applicant.identity_id_number}}</div>
      </div>
      <div class="info-item">
        <div class="info-label">Date of Birth</div>
        <div class="info-value">{{applicant.identity_date_of_birth}}</div>
      </div>
      <div class="info-item">
        <div class="info-label">Gender</div>
        <div class="info-value">{{applicant.identity_sex}}</div>
      </div>
      <div class="info-item">
        <div class="info-label">Mobile Number</div>
        <div class="info-value">{{applicant.contact_mobile}}</div>
      </div>
      <div class="info-item">
        <div class="info-label">Email Address</div>
        <div class="info-value">{{applicant.contact_email}}</div>
      </div>
    </div>
  </div>

  <div class="section">
    <h3>Coverage Details</h3>
    <table>
      <tr>
        <td>Plan Type:</td>
        <td><strong>{{#applicant.plan_selection_individual_plan}}Individual{{/applicant.plan_selection_individual_plan}}{{#applicant.plan_selection_family_plan}}Family{{/applicant.plan_selection_family_plan}}{{#applicant.plan_selection_parents_plan}}Parents{{/applicant.plan_selection_parents_plan}}{{#applicant.plan_selection_extended_plan}}Extended Family{{/applicant.plan_selection_extended_plan}}</strong></td>
      </tr>
      <tr>
        <td>Cover Amount:</td>
        <td><strong>{{applicant.plan_selection_individual_cover}}{{applicant.plan_selection_family_cover}}{{applicant.plan_selection_parents_cover}}</strong></td>
      </tr>
    </table>
  </div>

  {{#applicant.extended_members_json}}
  <div class="section">
    <h3>Extended Family Members</h3>
    <p style="font-size: 12px; color: #666;">This application includes extended family member coverage.</p>
  </div>
  {{/applicant.extended_members_json}}

  <div class="section">
    <h3>Consultant Details</h3>
    <div class="info-grid">
      <div class="info-item">
        <div class="info-label">Consultant Name</div>
        <div class="info-value">{{applicant.agent_consultant_name}}</div>
      </div>
      <div class="info-item">
        <div class="info-label">Staff Code</div>
        <div class="info-value">{{applicant.agent_staff_code}}</div>
      </div>
      <div class="info-item">
        <div class="info-label">Phone</div>
        <div class="info-value">{{applicant.agent_consultant_phone}}</div>
      </div>
      <div class="info-item">
        <div class="info-label">Email</div>
        <div class="info-value">{{applicant.agent_consultant_email}}</div>
      </div>
      <div class="info-item">
        <div class="info-label">NAMFISA Registered</div>
        <div class="info-value">{{applicant.agent_namfisa_registered}}</div>
      </div>
      <div class="info-item">
        <div class="info-label">NAMFISA License</div>
        <div class="info-value">{{applicant.agent_namfisa_license}}</div>
      </div>
    </div>
  </div>

  <div class="section">
    <h3>Declaration</h3>
    <div class="declaration-text">
      <p>I, the undersigned, hereby declare that:</p>
      <ul>
        <li>All information provided in this application is true, accurate, and complete to the best of my knowledge.</li>
        <li>I understand that any false or misleading information may result in the rejection or cancellation of my policy.</li>
        <li>I have read and understood the terms and conditions of the funeral cover policy.</li>
        <li>I authorize the insurer to verify the information provided and to collect any necessary data for underwriting purposes.</li>
        <li>I consent to the processing of my personal data in accordance with applicable data protection laws.</li>
      </ul>
    </div>
  </div>

  <div class="section">
    <h3>Applicant Signature</h3>
    <div class="signature-box">
      <h4>Main Insured / Applicant</h4>
      {{{signatures.declaration_signature}}}
      <div class="signature-date">
        <strong>Signature Date:</strong> {{applicant.declaration_signature_date}}
      </div>
    </div>
  </div>

  <div class="section">
    <h3>Consultant Signature</h3>
    <div class="signature-box">
      <h4>Nedbank Consultant</h4>
      {{#signatures.consultant_consultant_signature}}
        {{{signatures.consultant_consultant_signature}}}
      {{/signatures.consultant_consultant_signature}}
      {{^signatures.consultant_consultant_signature}}
        <p style="color: #999; font-style: italic;">No consultant signature provided</p>
      {{/signatures.consultant_consultant_signature}}
      <div class="signature-date">
        <strong>Signature Date:</strong> {{applicant.consultant_signature_date}}
      </div>
    </div>
  </div>

  <!-- CLIENT ADVICE RECORD (CAR) - PAGE 1 -->
  <div class="car-page">
    <div style="overflow: auto; margin-bottom: 20px;">
      <img style="float: left;" src="data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAToAAAE5CAYAAAAA1uzyAAAACXBIWXMAAC4jAAAuIwF4pT92AAAQ40lEQVR4nO3dX4gd5RnH8ffETU2WSGJ6UEGCKUrTuywIvWrMcnohsUVXg0IqrVKPRSmitgmK/zYBQ6MJMVYiYlbQFFGqsfFCpTeb1Vz1QrJeRqwk5iaVNWarbKJGT5k4Rybpzu6ZM88787zP+/1AQEI4Z84c39/8zsy88zY6nY4DAMsW8O0CsI6gA2AeQQfAPIIOgHkEHQDzCDoA5hF0AMwj6ACYR9ABMI+gA2AeQQfAPIIOgHkEHQDzCDoA5hF0AMwj6ACYR9ABMI+gA2AeQQfAPIIOgHkEHQDzCDoA5hF0AMwj6ACYR9ABMI+gA2AeQQfAPIIOgHkEHQDzCDoA5hF0AMwj6ACYR9ABMI+gA2AeQQfAPIIOgHkEHQDzCDoA5hF0AMwj6ACYR9ABMI+gA2AeQQfAPIIOgHkEHQDzCDoA5hF0AMwj6ACYR9ABMI+gA2AeQReARrs1lPyJfT9o1Wi3bo99H2jX6HQ6se8D1Rrt1mbn3Gi6jVs6Y+ObY98nWjTarZXOuf3OudXOuQ+cc7d3xsYnY98vGhF0SqUN7sV0EGUxoBRotFv3OeeSg87S87aGg5FCBJ1C57W4PAyoGqQtLjkArZ3j3TkYKUPQKTJHi8vDgKrQHC0uDwcjJQg6BRrt1rJ0AN3b59YwoDzqscXl4WCkAEFXs0a7NZwOoitKbkkyoEY6Y+NHgt8pivTR4vJwMKoRQVcTgRY3m+nkNTtj47tC3jcalGxxeTgY1YSgq4Fgi8vzbvpziQHVh0a7NZJ+P2Vb3Gw4GNWAoKuQpxaXhwFVUPr9JAF3QwVvx8GoQgRdRSpocXkYUD3w3OLycDCqCEHnWcUtLg8DKkfFLS4PByPPCDqPamoJc2FAZSj7fjgYeUTQeSDdEoZXfT+ff+KwyK1Y02nY7Zd4sRBJfz9DK65yRz877k7OfCnxchyMPODpJcLSlnBEYhAtG1zixm7bOHVg006X/En+O/m7kpL28o9Gu7U/HfBRkfx+un7/i3VHP9728nT3gFRScjvLZLqdEEKjE+Kjxb3xxy3TFw9edM7Pqs9nvpi+affoUtpdMT7Plf51wz1H7/nljWcvMr1w8O2pja891xRqd2+m389JiReLGY1OgK8Wd37IJZK/o90Vk17xnqzigtAda65rCra75P+nI7S78mh0JVTV4vIk7a61/c9LJ499JPH25tpdVVe8s40uK2l37Zd2NIXehnZXAo2uT+lTZStpcXmSf3to9Hm3bf2d0wIfyVS7q7LF5Una3SdPvjqVXKwQQLsrgUZXkPQcyKItLs+xE59OXf/MI83Y210d9y3mNbqsJ955ZfrBfXukbmOh3RVEoysgfZLFpETI9dvi8qxYfknTQ7vbFVK709Di8jywbsNS2l19aHQ90Nri8gi3u6Npe5jwsa1SklCuK+B6aXRZwu3u6fRGY9rdHGh089Dc4vIIt7tkAB/Q2u7SFdJUtrg8wu3u3vS+u2EvG2sEjS5HaC0uj+V21+PaGt4VbXRd33x7ZuahN8YW7Pjn3xcJbSPtLgdBNwvBp8qebXE7br5rKrkC52Nbe7XptedOWxlQfayt4VW/Qdf1wbF/T43sfrR5ZOq4xGYGcaqhagRdRjqAdoXe4vJYGFBaWlxW2aBztDvvOEeXSgfQoZDOxRW1esWVzQ+37p3ZeO0tpwVe7odzd1Vse+ZcnKqQk7LwgoHB7TfftWhydM/UyuZlEq/KubuM6Bud9M8gbS0uj3C787rSlcYWlyXR6LJ8tLvO2Ph9Qq8VpKiDTnIAaTkXV4SHASW60lV6QWi/lnNxeaSDrmvi8OTUjbsfk3pAQNTLLkYZdLG2uDwa253kBSHffAVd4qsz35y+dc/W7/a9/96g0EtGuexidEEXe4vLo6XdeVpm0CufQddFuysnmqCjxfWmzgEVUovLqiLoHO2uFPNBJz3J21KLy1P1gAqxxWVVFXRdtLviTN9eIj3JO2lxyUMVLYdc4sKBhYtev3vz4IFNOyUe7pkYTW4NSQPtHJJT7GIxvGqoeXznvtNCD/dMfuEcSk/pmGWy0dHi5Ai3ux9Wugq9xWVV3eiyhB/dnrS7EYsL85gLunQATUgtFG31XFxRwj+XkpWuhkI7F5enzqBzrCPSE4s/XVdKhJzW2Q516f5cWn/1NTMCm7DWSshp4GEdEZHfxJowBWwWsZyLK8rDuTsIEl6YxxSCLoMW15uk3TGgdMq2u9j3RRZBl6LFFSP8cwnChBfmCV70QUeLK4efS3p1nzT94LoNn8e+L6IOOlqcDNqdbnesue6/se+DqIPuqksuP7XkwsULFWyKCbQ7aBV10I0dfGvxTx/+3WDy9A4Fm2MC7Q4aRX+OLnk00dCWO5vJmgrJEzwUbJIJ3XbHyXBoEH3QdSWPJ6LdyUnaneCyi0DfCLoM2p0fwuuYAoURdLOg3ckTXlQbKISgy0G784N2hzoQdPOg3cmj3aFqBF0PaHd+0O5QFYKuANqdvG67E1pUG5gVQVcQ7c4P4VXqgXMQdH2i3clbveLK5odb987Q7iCNoCuBdidv4QUDg7Q7SCPoBNDu5NHuIImgE0K7k0e7gxSCThjtTh7tDmURdB7Q7uR12x0L86AfBJ1HtDt5wssuIhIEnWe0O3ksu4iiCLqK0O7k0e7QK4KuQrQ7ebQ79IKgqwHtTh7tDnMh6GpCu5NHu0Megq5mtDt5Sbtj2UVkEXQK0O7ksewisgg6RWh38lhUG46g04d2J492B4JOKdqdPNpdvAg6xWh38mh3cSLoAkC7k9dtdyzMEweCLhC0O3lJu2PZxTgQdIGh3clj2UX7CLoA0e7ksai2bQRdwGh38mh3NhF0gaPdyaPd2UPQGUG7k0e7s4OgM4R2J6/b7liYJ2wEnUG0O3ksuxg2gs4o2p08ll0MF0FnHO1OFotqh4mgiwDtTh7tLiwEXURod7K67e4Pa399qaXPZRFBFxnanbxkrQprn8kagi5StDvEhKCLGO0OsSDoQLuDeQQdzqLdwTKCDueg3cEigg7/h3YHawg65KLdwQqCDnOi3cECgg49od0hZAQdeka7Q6gIOhRGu0NoCDr0hXaHkBB0KIV2hxAQdCiNdgftCDqIod1BK4IOomh30Iiggxe0O2hC0MEb2h20IOjgHe0OdSPoUAnaHepE0KFStDvUgaBD5Wh3qBpBh9rQ7lAVgg61ot2hCgQdVKDdwSeCDmrQ7uALQQd1aHeQRtBBJdodJBF0UI12BwkEHdSj3aEsgg7BoN2hXwQdgkK7Qz8IOgSJdociCDoEi3aHXhF0CB7tDvMh6GAC7Q5zIehgCu0OsyHoYA7tDucj6GAW7Q5dBB1Mo93BEXSIBe0ubgQdokG7ixdBh+jQ7uJD0CFKtLu4EHSIGu0uDgQdoke7s4+gA1K0O7sIOiCDdmcTQQfMgnZnC0EH5KDd2UHQAfOg3YWPoAN6QLsLG0EHFEC7CxNBBxREuwsPQReIfz387Jcrm5fFvhtUod2Fg6ALxM9/8rMlhx/fe2r91dfQIBSh3YWBoAvIjwYGFr9+9+bBA5t2Ti0bXBL77lCFdqcbQReg4VVDzeM7952m3elCu9OLoAvUhQMLFyXtbuy2jbQ7ZWh3+hB0gbtjzXXNj7e9PD28aij2XaEK7U4Xgs6AiwcvWnpg006XtLvY94U2tDsdCDpDknb3yZOvTg2tuCr2XaEK7a5+BJ0xK5Zf0jw0+rzbtv7O6dj3hTa0u/oQdEY9sG7D0iNPvHKCm4x1od3Vg6Az7IofX7r8w617ZzZee8vp2PeFNrS7ahF0xi28YGBw+813LZoc3TNFu9OFdlcdgi4Sq1dc2WQKmU60O/8IuogwhUwv2p1fBF2EmEKmF+3OD4IuUkwh04t2J4+gixxTyPSi3ckh6MAUMsVodzIIOvyAKWR60e7KIehwDqaQ6UW76x9Bh1kxhUwv2l1xBB1yMYVML9pdMQQd5sQUMt1od70h6NATppDpRbubH0GHnjGFTDfaXT6CDoUxhUwv2t3sCDr0hSlkumXb3Znvvh2IfX8QdCiFKWR6ddvd3X/bdXns+4KgQ2ndKWTtNb86xd7UZ+LwZOy7gKCDjCfeeWV67OBbi9md0Cj63+4o59iJT6euf+aR5uSxj5ayK6EVQYe+vXDw7an2Szua7EFoR9ChsM9nvpi+affo0onDk4QcgkDQoZCkxW187bnmyZkv2XEIBkGHnnx15pvTt+7Z+t2+99+jxSE4Fq+6JtfS31SwHWZMHJ6cuuxP6xfte/+9QaHPtMU5927s+1WpD5xz+619qEan01GwGfIa7daIc+5F55yJq4GdsfHK3/PrM2dO/WbP4x3BgEsG0e2dsfGzN3Y12q37nHNPCb02ytvSGRvfbHE/mg069/1AWuacS764exVsTilVB10ydWhk96PN5O56IbMOoka7NZQekFZX+gGRddQ5N9I9AFlkOui6Gu3WcDqYrtCxRcVVFXTJRPCH3hhbkMyVFHrJngZRo91KQnBU6D3Ru6eTMtAZGz9peZ9FEXTOQLurIuiOfvafE8Pb718u2OIKDSLaXaWOpqcRJmL4sNEEXVeo7c530CVTuB7ct0fqfGapQUS78y6KFpcVXdC5QNudr6DLTOGSekmRQUS78yKqFpcVZdB1hdTufASd8BQuL4OIdicmuhaXFXXQuYDanWTQZaZwSb2k10GUtrv9IV9MqlG0LS4r+qDr0v5TSSrohKdwVTaILN0qVKE30+8nyhaXRdCdR+tPpbJBl5nCJXXzby2DyMKtQhWYTr8bczMc+kXQzUJjuysTdMkUrht3PybV4mofRLS7OdHiZkHQzUFTu+sn6DxM4VI1iGh356DFzYGgm4eWdlc06ISncKkdRLS7s2hx8yDoelR3u+s16DxM4QpiEEXa7mhxPSLoCkjb3S7n3Nqq37uXoBOewhXcIErbXRJ2NyjYHN9ocQUQdH1IHy+0ucpHQM0XdMJTuIIeRNYe0XWe6fSexV2qtko5gq5PjXZrZTqYKml3eUEnPIXLzCAy2u7eTQ9ARxRsS1AIupKqanezBZ3wFC6Tg8hIu6PFlUTQCaii3WWDTngKl/lBFHi7o8UJIOgE+Wx33aATnsIV1SAKrN3R4gQRdMJ8tbuZZ9/5+rcv/OWM0M2/0Q6iQNodLU4YQedJo926Pb0VRaQ9LBtc4mhxcuq4ct6j+2lx8gg6jxS2BwZRRtVXzudxzgppkEXQVUDBuSEG0RwUtDuzywxqQdBVpMZ2xyDqQU3tjgNQRQi6ilXY7hhEfaiw3XEAqhBBV4MK2h2DqATP7Y4DUA0Iuhp5aHcMIkFpu3tK8CU5ANWEoKuZ4PPUGEQeCD2PMFlbY4QDUH0IOiVKPE+NQVSBEs8jjHqZQS0IOkX6aHcMogoVbHcsM6gIQadQD+2OQVSjHtodByBlCDql5mh3DCIFctodByClCDrlMu3OMYj0ybQ7DkCKEXQBSNudYxDplHw/fDe6EXQAzFvAVwzAOoIOgHkEHQDzCDoA5hF0AMwj6ACYR9ABMI+gA2AeQQfAPIIOgHkEHQDzCDoA5hF0AMwj6ACYR9ABMI+gA2AeQQfAPIIOgHkEHQDzCDoA5hF0AMwj6ACYR9ABMI+gA2AeQQfAPIIOgHkEHQDzCDoA5hF0AMwj6ACYR9ABMI+gA2AeQQfAPIIOgHkEHQDzCDoA5hF0AMwj6ACYR9ABMI+gA2AeQQfAPIIOgHkEHQDzCDoA5hF0AMwj6ACYR9ABMI+gA2AeQQfAPIIOgHkEHQDznHP/A67tOyTyldoMAAAAAElFTkSuQmCC" class="car-logo" alt="Nedbank Logo">
    </div>
    <div class="car-header">
      <strong>CLIENT RECORD OF ADVICE<br>FOR INDIVIDUALS AND JURISTICS</strong>
    </div>

    <h2 class="car-section-title">CLIENT INFORMATION</h2>

    <div class="car-checkbox-group">
      <label><input type="checkbox" checked> New client</label>
      <label><input type="checkbox"> Existing client</label>
      <label>CIF Number: <span class="car-line" style="display:inline-block;width:120px;"></span></label>
    </div>

    <div class="car-row">
      <div>Client name / Legal entity name:</div>
      <div class="car-line">{{applicant.identity_title}} {{applicant.identity_first_name}} {{applicant.identity_last_name}}</div>
    </div>

    <div class="car-row">
      <div>Email address:</div>
      <div class="car-line">{{applicant.contact_email}}</div>
    </div>

    <h2 class="car-section-title">Individuals</h2>

    <div class="car-row">
      <div>Identity / Passport number:</div>
      <div class="car-line">{{applicant.identity_id_number}}</div>
    </div>

    <div class="car-row">
      <div>Monthly income (N$):</div>
      <div class="car-line">{{applicant.employment_monthly_income}}</div>
    </div>

    <div class="car-row">
      <div>Monthly expenditure (N$):</div>
      <div class="car-line"></div>
    </div>

    <h2 class="car-section-title">Juristic Person</h2>

    <div class="car-row">
      <div>Registration number:</div>
      <div class="car-line"></div>
    </div>

    <div class="car-row">
      <div>Business address:</div>
      <div class="car-line"></div>
    </div>

    <div class="car-row">
      <div>Postal address:</div>
      <div class="car-line">{{applicant.postal_address}}</div>
    </div>

    <div class="car-row">
      <div>Contact person:</div>
      <div class="car-line"></div>
    </div>

    <div class="car-row">
      <div>Tel. no (w):</div>
      <div class="car-line">{{applicant.contact_mobile}}</div>
    </div>

    <h2 class="car-section-title">THE FOLLOWING SECTION MUST BE COMPLETED IN FULL</h2>

    <table class="car-table">
      <tr>
        <th>What are the client's needs?</th>
        <th>Transactional</th>
        <th>Investment & Savings</th>
        <th>Credit</th>
        <th>Digital</th>
        <th>Other</th>
      </tr>
      <tr>
        <td></td>
        <td></td>
        <td></td>
        <td></td>
        <td></td>
        <td style="text-align: center;">☑</td>
      </tr>
      <tr>
        <td colspan="6">Details: Funeral Cover Insurance</td>
      </tr>
      <tr>
        <td colspan="6">Which products were discussed with the client?<br><strong>NNLA Funeral Cover - {{application.productName}}</strong></td>
      </tr>
      <tr>
        <td colspan="6">Which products were chosen by the client?<br><strong>NNLA Funeral Cover - {{application.productName}}</strong></td>
      </tr>
    </table>
  </div>

  <!-- CLIENT ADVICE RECORD (CAR) - PAGE 2 -->
  <div class="page-break">
    <h2 class="car-section-title">DECLARATION BY INTERMEDIARY</h2>

    <p>
      I confirm that I have comprehensively and clearly discussed all appropriate
      products with the client, based on their needs.
    </p>

    <div class="car-row">
      <div>Signed at:</div>
      <div class="car-line">Digital</div>
    </div>

    <div class="car-row">
      <div>Date:</div>
      <div class="car-line">{{applicant.consultant_signature_date}}</div>
    </div>

    <div class="car-row">
      <div>Intermediary name:</div>
      <div class="car-line">{{applicant.agent_consultant_name}}</div>
    </div>

    <div class="car-row">
      <div>Employee number:</div>
      <div class="car-line">{{applicant.agent_staff_code}}</div>
    </div>

    <div class="car-signature-line">
      {{#signatures.consultant_consultant_signature}}
        {{{signatures.consultant_consultant_signature}}}
      {{/signatures.consultant_consultant_signature}}
    </div>
    <div>Signature of Intermediary</div>

    <h2 class="car-section-title">DECLARATION BY CLIENT</h2>

    <ul>
      <li>The advisor showed their licence before rendering financial services.</li>
      <li>I received product information including pricing, costs, features, benefits and terms.</li>
      <li>This information was explained and understood.</li>
      <li>The product(s) chosen meet my financial needs and objectives.</li>
      <li>A complaints process and conflict of interest policy are available.</li>
    </ul>

    <div class="car-signature-line">
      {{{signatures.declaration_signature}}}
    </div>
    <div>Signature of client</div>
  </div>

  <div class="footer">
    <p><strong>Certificate ID:</strong> {{certificateId}}</p>
    <p><strong>Generated:</strong> {{generatedAt}}</p>
    <p>This document was generated automatically by the NedAccess Application System.</p>
  </div>
</body>
</html>`;

const PERSONAL_LOAN_TEMPLATE = `<!DOCTYPE html>
<html>
<head>
  <meta charset="UTF-8">
  <style>
    body {
      font-family: 'Arial', sans-serif;
      padding: 40px;
      line-height: 1.6;
      color: #333;
    }
    .header {
      text-align: center;
      margin-bottom: 30px;
      border-bottom: 3px solid #27ae60;
      padding-bottom: 20px;
    }
    .header h1 {
      color: #27ae60;
      margin: 0 0 10px 0;
    }
    .header p {
      margin: 5px 0;
      color: #7f8c8d;
    }
    .section {
      margin: 30px 0;
    }
    .section h3 {
      background: #ecf0f1;
      padding: 10px 15px;
      margin: 20px 0 15px 0;
      border-left: 4px solid #27ae60;
    }
    .info-grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 15px;
      margin: 15px 0;
    }
    .info-item {
      padding: 10px;
      background: #f9f9f9;
      border-radius: 4px;
    }
    .info-label {
      font-weight: 600;
      color: #555;
      font-size: 12px;
      text-transform: uppercase;
    }
    .info-value {
      margin-top: 5px;
      font-size: 14px;
    }
    .loan-summary {
      background: #e8f5e9;
      padding: 20px;
      border-radius: 8px;
      margin: 20px 0;
      border: 2px solid #27ae60;
    }
    .loan-summary h4 {
      margin: 0 0 15px 0;
      color: #27ae60;
    }
    .signature-box {
      border: 2px solid #bdc3c7;
      padding: 20px;
      margin: 20px 0;
      border-radius: 8px;
      background: #ffffff;
    }
    .signature-box h4 {
      margin: 0 0 15px 0;
      color: #2c3e50;
    }
    .signature-image {
      max-width: 400px;
      border-bottom: 2px solid #2c3e50;
      display: block;
      margin: 10px 0;
    }
    .declaration-text {
      background: #f8f9fa;
      padding: 20px;
      border-left: 4px solid #27ae60;
      margin: 20px 0;
      font-size: 13px;
      line-height: 1.8;
    }
    .footer {
      margin-top: 50px;
      padding-top: 20px;
      border-top: 1px solid #ddd;
      font-size: 11px;
      color: #95a5a6;
      text-align: center;
    }
    table {
      width: 100%;
      border-collapse: collapse;
      margin: 15px 0;
    }
    table td {
      padding: 8px;
      border-bottom: 1px solid #ecf0f1;
    }
    table td:first-child {
      font-weight: 600;
      color: #555;
      width: 40%;
    }
  </style>
</head>
<body>
  <div class="header">
    <h1>{{application.productName}}</h1>
    <h2>Loan Agreement & Signature Document</h2>
    <p><strong>Application ID:</strong> {{application.id}}</p>
    <p><strong>Submitted:</strong> {{application.submittedAt}}</p>
    <p><strong>Status:</strong> {{application.status}}</p>
  </div>

  <div class="section">
    <div class="loan-summary">
      <h4>Loan Summary</h4>
      <table>
        <tr>
          <td>Loan Amount:</td>
          <td><strong>{{applicant.loan_details_loan_amount}}</strong></td>
        </tr>
        <tr>
          <td>Loan Term:</td>
          <td><strong>{{applicant.loan_details_loan_term_in_months}} months</strong></td>
        </tr>
        <tr>
          <td>Purpose:</td>
          <td>{{applicant.loan_details_loan_purpose}}</td>
        </tr>
      </table>
    </div>
  </div>

  <div class="section">
    <h3>Applicant Information</h3>
    <table>
      <tr>
        <td>Employment Type:</td>
        <td>{{applicant.employment_employment_type}}</td>
      </tr>
      <tr>
        <td>Employer:</td>
        <td>{{applicant.employment_present_employer}}</td>
      </tr>
      <tr>
        <td>Gross Monthly Salary:</td>
        <td>{{applicant.income_gross_monthly_salary}}</td>
      </tr>
      <tr>
        <td>Net Salary:</td>
        <td>{{applicant.income_net_salary}}</td>
      </tr>
    </table>
  </div>

  <div class="section">
    <h3>Banking Details</h3>
    <table>
      <tr>
        <td>Bank Name:</td>
        <td>{{applicant.bank_bank_name}}</td>
      </tr>
      <tr>
        <td>Account Number:</td>
        <td>{{applicant.bank_account_number}}</td>
      </tr>
    </table>
  </div>

  <div class="section">
    <h3>Declaration & Agreement</h3>
    <div class="declaration-text">
      <p>I, the undersigned, hereby declare and agree that:</p>
      <ul>
        <li>All information provided in this loan application is true, accurate, and complete.</li>
        <li>I have read and understood the loan agreement terms and conditions.</li>
        <li>I authorize the lender to verify my employment, income, and credit history.</li>
        <li>I understand that the loan is subject to approval and that approval is not guaranteed.</li>
        <li>I agree to repay the loan according to the agreed schedule and terms.</li>
        <li>I consent to debit order deductions from my specified bank account for loan repayments.</li>
        <li>I understand that failure to repay may result in legal action and affect my credit record.</li>
      </ul>
    </div>
  </div>

  <div class="section">
    <h3>Signatures</h3>
    <div class="signature-box">
      <h4>Applicant Signature</h4>
      {{{signatures.declaration_signature}}}
    </div>
  </div>

  <div class="footer">
    <p><strong>Certificate ID:</strong> {{certificateId}}</p>
    <p><strong>Generated:</strong> {{generatedAt}}</p>
    <p>This document was generated automatically by the NedAccess Application System.</p>
  </div>
</body>
</html>`;

const VAF_TEMPLATE = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>Private Banking Credit Application</title>
  <style>
    @page {
      size: A4 portrait;
      margin: 18mm;
    }

    body {
      font-family: Arial, sans-serif;
      font-size: 12px;
      line-height: 1.25;
      color: #111;
      margin: 0;
      padding: 0;
      background: #fff;
    }

    .page {
      width: 100%;
      max-width: 980px;
      margin: 0 auto 24px auto;
      padding: 10px 12px 18px 12px;
      box-sizing: border-box;
      page-break-after: always;
      border: 1px solid #222;
    }

    .decision-page {
      border: 4px solid #111;
      padding: 18px;
    }

    .top-logos {
      display: flex;
      justify-content: flex-start;
      align-items: flex-end;
      gap: 120px;
      margin-bottom: 12px;
    }

    .top-logos img {
      max-height: 120px;
      object-fit: contain;
    }

    .doc-title {
      text-align: center;
      font-weight: bold;
      text-transform: uppercase;
      margin: 4px 0 6px 0;
      font-size: 17px;
      border-top: 4px solid #111;
      padding-top: 8px;
    }

    .section-bar {
      background: #d9d9d9;
      border-top: 1px solid #111;
      border-bottom: 1px solid #111;
      font-weight: bold;
      text-transform: uppercase;
      text-align: center;
      padding: 3px 6px;
      margin-top: 10px;
    }

    .subheading {
      font-weight: bold;
      margin: 10px 0 6px 0;
    }

    .highlight {
      background: #fff200;
      padding: 0 2px;
    }

    .small {
      font-size: 11px;
    }

    .tiny {
      font-size: 10px;
    }

    .muted {
      color: #777;
    }

    .right {
      text-align: right;
    }

    .center {
      text-align: center;
    }

    .bold {
      font-weight: bold;
    }

    .underline {
      text-decoration: underline;
    }

    .spacer-8 {
      height: 8px;
    }

    .spacer-12 {
      height: 12px;
    }

    .spacer-20 {
      height: 20px;
    }

    table {
      width: 100%;
      border-collapse: collapse;
      table-layout: fixed;
    }

    th, td {
      border: 1px solid #111;
      padding: 4px 6px;
      vertical-align: top;
      word-wrap: break-word;
    }

    th {
      background: #e6e6e6;
      font-weight: bold;
    }

    .no-border td,
    .no-border th {
      border: none;
      padding: 2px 4px;
    }

    .tight td,
    .tight th {
      padding: 3px 5px;
    }

    .sheet td,
    .sheet th {
      min-height: 24px;
    }

    .grey {
      background: #ededed;
    }

    .green {
      background: #a9d18e;
    }

    .light-green {
      background: #e2f0d9;
    }

    .orange {
      background: #f4b183;
    }

    .blue {
      background: #b4c7e7;
    }

    .dark {
      background: #4f4f4f;
      color: #fff;
    }

    .black {
      background: #000;
      color: #fff;
    }

    .box {
      border: 1px solid #111;
      padding: 8px;
      min-height: 70px;
    }

    .line {
      display: inline-block;
      min-width: 180px;
      border-bottom: 2px dashed #111;
      height: 16px;
      vertical-align: bottom;
    }

    .line.short {
      min-width: 90px;
    }

    .line.medium {
      min-width: 140px;
    }

    .line.long {
      min-width: 280px;
    }

    ul {
      margin: 6px 0 6px 22px;
    }

    li {
      margin-bottom: 4px;
    }

    .two-col {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 12px;
    }

    .three-col {
      display: grid;
      grid-template-columns: 1fr 1fr 1fr;
      gap: 12px;
    }

    .family-tree {
      text-align: center;
      padding: 12px 0 16px 0;
      min-height: 470px;
    }

    .family-title {
      font-size: 16px;
      font-weight: bold;
      text-decoration: underline;
      margin-bottom: 22px;
    }

    .family-note {
      font-size: 15px;
      margin-bottom: 20px;
    }

    .tree-wrap {
      position: relative;
      width: 100%;
      height: 250px;
      margin: 0 auto;
    }

    .tree-box {
      position: absolute;
      border-radius: 12px;
      padding: 18px 10px;
      text-align: center;
      font-size: 14px;
      box-sizing: border-box;
    }

    .tree-box.green-box {
      background: #a9d18e;
      width: 260px;
      left: 50%;
      transform: translateX(-50%);
      top: 10px;
    }

    .tree-box.blue-box.left {
      background: #9dc3e6;
      width: 260px;
      left: 180px;
      top: 150px;
    }

    .tree-box.blue-box.right {
      background: #9dc3e6;
      width: 260px;
      right: 180px;
      top: 150px;
    }

    .tree-line {
      position: absolute;
      height: 2px;
      background: #111;
      transform-origin: left center;
    }

    .tree-line.left {
      width: 170px;
      top: 108px;
      left: calc(50% - 5px);
      transform: rotate(153deg);
    }

    .tree-line.right {
      width: 170px;
      top: 108px;
      left: calc(50% + 5px);
      transform: rotate(27deg);
    }

    .tree-percent {
      position: absolute;
      top: 112px;
      font-size: 14px;
    }

    .tree-percent.left {
      left: calc(50% - 70px);
    }

    .tree-percent.right {
      right: calc(50% - 70px);
    }

    .calc-table td,
    .calc-table th {
      padding: 3px 5px;
    }

    .signature-line {
      border-bottom: 2px solid #111;
      min-height: 26px;
      margin-top: 14px;
      margin-bottom: 4px;
    }

    .decision-grid {
      margin-top: 12px;
    }

    .decision-label {
      font-weight: bold;
      font-size: 15px;
      margin: 16px 0 8px 0;
      text-transform: uppercase;
      text-decoration: underline;
    }

    .dashed-area {
      min-height: 42px;
      border-top: 2px dashed #111;
      padding-top: 10px;
      margin-top: 6px;
    }

    .footer-note {
      text-align: right;
      color: #b3b3b3;
      font-size: 11px;
      margin-top: 10px;
    }
  </style>
</head>
<body>

  <!-- PAGE 1 -->
  <div class="page">
    <div class="top-logos">
      <img src="{{assets.nedbank_logo}}" alt="Nedbank Logo" />
      <img src="{{assets.nedbank_africa_logo}}" alt="Nedbank Africa Logo" />
    </div>

    <div class="doc-title">Private Banking Credit Application</div>

    <div class="section-bar">Details of Borrower</div>
    <table class="tight">
      <tr>
        <td class="bold" style="width:28%;">Client / Group Name</td>
        <td style="width:24%;">{{borrower.client_group_name}}</td>
        <td class="bold" style="width:24%;">Facility Letter</td>
        <td style="width:24%;">{{application.facility_letter}}</td>
      </tr>
      <tr>
        <td class="bold">Application Date</td>
        <td>{{application.application_date}}</td>
        <td class="bold">Group Number</td>
        <td>{{borrower.group_number}}</td>
      </tr>
      <tr>
        <td class="bold">Customer Number</td>
        <td>{{borrower.customer_number}}</td>
        <td class="bold">CIF</td>
        <td>{{borrower.cif_number}}</td>
      </tr>
      <tr>
        <td class="bold">PBS dated</td>
        <td>{{borrower.pbs_dated}}</td>
        <td class="bold">Authority Initial</td>
        <td>{{borrower.authority_initial}}</td>
      </tr>
      <tr>
        <td class="bold">Audited Accounts Per</td>
        <td>{{borrower.audited_accounts_per}}</td>
        <td class="bold">Client Since</td>
        <td>{{borrower.client_since}}</td>
      </tr>
      <tr>
        <td class="bold">Management Acc's Per</td>
        <td>{{borrower.management_accounts_per}}</td>
        <td class="bold">Review Month</td>
        <td>{{borrower.review_month}}</td>
      </tr>
      <tr>
        <td class="bold">RM Name</td>
        <td>{{consultant.name}}</td>
        <td class="bold">ROE (including this request)</td>
        <td>{{borrower.roe}}</td>
      </tr>
    </table>

    <div class="section-bar">Application Process Checklist</div>
    <table class="tight">
      <tr>
        <td style="width:40%;">Names confirmed according to ID</td>
        <td class="center" style="width:10%;">{{checklist.names_confirmed}}</td>
        <td style="width:40%;">If married, spouse names confirmed against ID</td>
        <td class="center" style="width:10%;">{{checklist.spouse_names_confirmed}}</td>
      </tr>
      <tr>
        <td>Marital Status Confirmed?</td>
        <td class="center">{{checklist.marital_status_confirmed}}</td>
        <td>MSD held according to the Marriage Certificate &amp; ANC?</td>
        <td class="center">{{checklist.marriage_docs_checked}}</td>
      </tr>
      <tr>
        <td>Physical address confirmed <span class="small">(Visit, Google, Municipal bill, etc.)</span></td>
        <td class="center">{{checklist.physical_address_confirmed}}</td>
        <td>Contact number confirmed</td>
        <td class="center">{{checklist.contact_confirmed}}</td>
      </tr>
      <tr>
        <td>Employer address confirmed <span class="small">(Visit, Google, Municipal bill, etc.)</span></td>
        <td class="center">{{checklist.employer_address_confirmed}}</td>
        <td>Verification of the client's payslip</td>
        <td class="center">{{checklist.payslip_verified}}</td>
      </tr>
      <tr>
        <td>Spouse employment confirmed</td>
        <td class="center">{{checklist.spouse_employment_confirmed}}</td>
        <td>Orphan Client?</td>
        <td class="center">{{checklist.orphan_client}}</td>
      </tr>
      <tr>
        <td>Bank Details confirmed if orphan?</td>
        <td class="center">{{checklist.bank_details_confirmed}}</td>
        <td>ITC Report obtained? <span class="highlight">{{checklist.itc_date}}</span></td>
        <td class="center">{{checklist.itc_report_obtained}}</td>
      </tr>
      <tr>
        <td>BL &amp; LN Obtained. <span class="highlight">{{checklist.bl_ln_date}}</span></td>
        <td class="center">{{checklist.bl_ln_obtained}}</td>
        <td>ITC of Spouse obtained? <span class="highlight">{{checklist.itc_spouse_date}}</span></td>
        <td class="center">{{checklist.itc_spouse_obtained}}</td>
      </tr>
    </table>

    <div class="section-bar">References &amp; Resources</div>
    <table class="tight small">
      <tr>
        <td>Link to all NBN Policies</td>
        <td><a href="{{resources.nbn_policies_link}}">{{resources.nbn_policies_label}}</a></td>
        <td>Retail Credit Policy <span class="small">(app. 23/02/23)</span></td>
        <td><a href="{{resources.retail_credit_policy_link}}">{{resources.retail_credit_policy_label}}</a></td>
      </tr>
      <tr>
        <td>Mortgage Finance Policy <span class="small">(app. 23/02/23)</span></td>
        <td><a href="{{resources.mortgage_finance_policy_link}}">{{resources.mortgage_finance_policy_label}}</a></td>
        <td>Vehicle &amp; Asset Finance Policy <span class="small">(app 23/02/23)</span></td>
        <td><a href="{{resources.vaf_policy_link}}">{{resources.vaf_policy_label}}</a></td>
      </tr>
    </table>

    <div class="section-bar">Request / Requirement</div>

    <div class="subheading"><span class="highlight">Annual Review</span></div>
    <div class="small">
      We herewith apply for the annual review of the client's facilities / group's facilities as follows,
    </div>
    <ul>
      <li>N$ <span class="highlight">{{annual_review.od_amount}}</span> - O/D i.n.o <span class="highlight">{{annual_review.od_name}}</span> to be reviewed until <span class="highlight">{{annual_review.od_review_until}}</span></li>
      <li>At current interest rates, the monthly interest that the client will pay on the facility will amount to N$ <span class="highlight">{{annual_review.od_monthly_interest}}</span> if assumed fully utilized.</li>
      <li>N$ <span class="highlight">{{annual_review.crc_amount}}</span> - CrC i.n.o <span class="highlight">{{annual_review.crc_name}}</span> to be reviewed until <span class="highlight">{{annual_review.crc_review_until}}</span></li>
      <li>N$ <span class="highlight">{{annual_review.da_amount}}</span> - D/A i.n.o <span class="highlight">{{annual_review.da_name}}</span> to be reviewed until <span class="highlight">{{annual_review.da_review_until}}</span></li>
    </ul>

    <div class="subheading"><span class="highlight">Other - P/L / CrC</span></div>
    <div class="small">We herewith seek approval for a new {{loan.product_name}} for the client</div>
    <ul>
      <li>N$ {{loan.amount_required}} - Amount Required</li>
      <li>{{loan.term_months}} month Term</li>
      <li>Rate = {{loan.interest_rate}} - at this rate the ROE is acceptable @ {{loan.roe}} for the client - in line with the PB offer</li>
      <li><span class="bold">N$ {{loan.calculated_installment}} - Calculated installment</span></li>
    </ul>

    <div class="subheading"><span class="highlight">Home Loan Finance</span></div>
    <div class="small">We herewith seek approval to finance a new property in the name of <span class="highlight">{{home_loan.property_owner}}</span>.</div>
    <ul>
      <li>N$ {{home_loan.purchase_price}} - Purchase Price</li>
      <li>N$ {{home_loan.deposit}} - Deposit (10%)</li>
      <li><span class="bold">N$ {{home_loan.finance_amount}} - Finance Amount</span></li>
      <li>{{home_loan.term_months}} month Term</li>
      <li>Rate = {{home_loan.interest_rate}} - at this rate the ROE is acceptable @ {{home_loan.roe}} for the client - in line with the PB offer</li>
      <li><span class="bold">N$ {{home_loan.calculated_installment}} - Calculated installment over {{home_loan.emp_term}} EMP @ {{home_loan.emp_rate}}</span></li>
      <li>Is this home loan part of the takeover campaign? If so, please specify it here. {{home_loan.takeover_campaign_note}}</li>
    </ul>

    <div class="footer-note">Format by: Piet Steenkamp</div>
  </div>

  <!-- PAGE 2 -->
  <div class="page">
    <div class="subheading"><span class="highlight">Vehicle Finance</span></div>
    <div>We herewith seek approval for vehicle finance for a new/used <span class="highlight">{{vehicle.make_model}}</span></div>
    <ul>
      <li>N$ {{vehicle.purchase_price}} - Purchase Price</li>
      <li>N$ {{vehicle.deposit}} - Deposit (10%)</li>
      <li><span class="bold">N$ {{vehicle.finance_amount}} - Finance Amount</span></li>
      <li>N$ {{vehicle.rv_amount}} - RV ({{vehicle.rv_percent}})</li>
      <li>{{vehicle.term_months}} month Term</li>
      <li>Rate = {{vehicle.interest_rate}} - at this rate the ROE is acceptable @ {{vehicle.roe}} for the client - in line with the PB offer</li>
      <li><span class="bold">N$ {{vehicle.calculated_installment}} - Calculated installment over {{vehicle.emp_term}} EMP @ {{vehicle.emp_rate}} with {{vehicle.rv_percent}} RV</span></li>
    </ul>

    <div style="margin-left: 95px; margin-top: 14px;">
      <div><a href="{{vehicle.retail_vaf_policy_link}}">Retail VAF Policy Guidelines</a></div>
      <ul>
        <li>Risk Bucket = {{vehicle.risk_bucket}} (NAV = N$ {{vehicle.nav}})</li>
        <li>New Vehicle / Used Vehicle ({{vehicle.vehicle_age}} years old)</li>
        <li>Trade Value: N$ {{vehicle.trade_value}}</li>
        <li>Retail Value: N$ {{vehicle.retail_value}}</li>
        <li><a href="{{vehicle.finance_parameters_link}}">Also see Finance Parameters</a></li>
        <li>{{vehicle.deposit_percent}} Deposit (NBN Client)</li>
        <li>{{vehicle.max_term}} Months = Max Term</li>
        <li>{{vehicle.max_rv}} RV Max</li>
      </ul>
      <div>The finance requested is therefore in line with the retail VAF policy and PB offering</div>
    </div>

    <div class="spacer-20"></div>

    <div style="width:320px;">
      <div class="bold" style="font-size:18px; margin-bottom:8px;">RV CALCULATOR</div>
      <table class="calc-table tight">
        <tr><td>Total Cost</td><td class="green right">{{rv.total_cost}}</td></tr>
        <tr><td>% of RV</td><td class="green right">{{rv.rv_percent}}</td></tr>
        <tr><td class="bold">RV Amount</td><td class="grey right">{{rv.rv_amount}}</td></tr>
        <tr><td class="bold">Rate</td><td class="green right">{{rv.rate}}</td></tr>
        <tr><td class="bold">Deposit</td><td class="green right">{{rv.deposit}} <span class="small">{{rv.deposit_percent}}</span></td></tr>
        <tr><td class="bold">PV</td><td class="grey right">{{rv.pv}} <span class="small">Finance Amount</span></td></tr>
        <tr><td class="bold">Term</td><td class="green right">{{rv.term}} <span class="small">Months</span></td></tr>
      </table>
      <div class="spacer-8"></div>
      <table class="calc-table tight" style="width:110px;">
        <tr><td class="green right bold">{{rv.payment}}</td></tr>
      </table>
    </div>

    <div class="section-bar">Purpose of the Facility</div>
    <div class="box">{{facility.purpose}}</div>

    <div class="section-bar">Background</div>
    <div class="box">
      {{background.summary}}
    </div>

    <div class="footer-note">Format by: Piet Steenkamp</div>
  </div>

  <!-- PAGE 3 -->
  <div class="page">
    <div class="section-bar">Family Tree</div>
    <div class="family-tree">
      <div class="family-title">INSERT FAMILY TREE HERE:</div>
      <div class="family-note">
        Start by deleting this content of this textbox.<br />
        Make use of the templates below, by copying and pasting.
      </div>

      <div class="tree-wrap">
        <div class="tree-box green-box">
          {{family_tree.business_name}}<br />
          <span class="small">(Reg No: {{family_tree.business_reg_no}})</span>
        </div>

        <div class="tree-line left"></div>
        <div class="tree-line right"></div>

        <div class="tree-percent left">{{family_tree.member_1_percent}}</div>
        <div class="tree-percent right">{{family_tree.member_2_percent}}</div>

        <div class="tree-box blue-box left">
          {{family_tree.member_1_name}}<br />
          <span class="small">(ID: {{family_tree.member_1_id}})</span>
        </div>

        <div class="tree-box blue-box right">
          {{family_tree.member_2_name}}<br />
          <span class="small">(ID: {{family_tree.member_2_id}})</span>
        </div>
      </div>
    </div>

    <div class="section-bar">Exposure Section</div>
    <div class="small" style="margin:8px 0 10px 0;">
      <span class="highlight">Information on the table below was updated on {{exposure.updated_at}}</span>
    </div>

    <table class="tight sheet">
      <tr>
        <th style="width:5%;">Entity No.</th>
        <th style="width:22%;">FACILITIES:<br />Borrower's Name:</th>
        <th style="width:7%;">Type of Facility</th>
        <th style="width:11%;">Present Limit (N$)</th>
        <th style="width:11%;">Proposed Limit (N$)</th>
        <th style="width:10%;">Outstanding Balance (N$)</th>
        <th style="width:10%;">Credit Balances (N$)</th>
        <th style="width:7%;">Rate</th>
        <th style="width:8%;">Exp / Review Date</th>
        <th style="width:9%;">Installment (p/m) (N$)</th>
      </tr>
      {{#exposure.rows}}
      <tr>
        <td>{{entity_no}}</td>
        <td>{{borrower_name}}</td>
        <td>{{facility_type}}</td>
        <td class="right">{{present_limit}}</td>
        <td class="right">{{proposed_limit}}</td>
        <td class="right">{{outstanding_balance}}</td>
        <td class="right">{{credit_balances}}</td>
        <td class="center">{{rate}}</td>
        <td class="center">{{review_date}}</td>
        <td class="right">{{installment}}</td>
      </tr>
      {{/exposure.rows}}
      <tr>
        <td colspan="3" class="bold center">TOTAL FACILITIES WITH NEDBANK</td>
        <td class="center bold">{{exposure.total_present_limit}}</td>
        <td class="center bold">{{exposure.total_proposed_limit}}</td>
        <td class="center bold">{{exposure.total_outstanding}}</td>
        <td class="center bold">{{exposure.total_credit}}</td>
        <td></td>
        <td></td>
        <td class="center bold">{{exposure.total_installment}}</td>
      </tr>
    </table>

    <div class="subheading underline">Notes to the exposure:</div>
    <ul>
      <li>Nedbank Namibia Interest rates at the time of this approval:
        <ul>
          <li>Repo Rate : {{rates.repo_rate}}</li>
          <li>Prime Rate : {{rates.prime_rate}}</li>
          <li>Home loan base : {{rates.home_loan_base}}</li>
          <li>Max usury : {{rates.max_usury}}</li>
        </ul>
      </li>
    </ul>

    <div class="footer-note">Format by: Piet Steenkamp</div>
  </div>

  <!-- PAGE 4 -->
  <div class="page">
    <div class="section-bar">Collateral Section</div>

    <table class="tight sheet">
      <tr>
        <th style="width:8%;">Status</th>
        <th style="width:6%;">Entity No.</th>
        <th style="width:55%;">COLLATERAL:<br />Borrower's Name:</th>
        <th style="width:12%;">Security Value (N$)</th>
        <th style="width:9%;">Security Norm %</th>
        <th style="width:10%;">Advance Value (N$)</th>
      </tr>
      {{#collateral.rows}}
      <tr>
        <td class="center">{{status}}</td>
        <td class="center">{{entity_no}}</td>
        <td>{{description}}</td>
        <td class="right">{{security_value}}</td>
        <td class="right">{{security_norm}}</td>
        <td class="right">{{advance_value}}</td>
      </tr>
      {{/collateral.rows}}
      <tr>
        <td colspan="3" class="bold center">TANGIBLE SECURITY FOR NEDBANK NAMIBIA</td>
        <td class="right bold">{{collateral.total_security_value}}</td>
        <td></td>
        <td class="right bold">{{collateral.total_advance_value}}</td>
      </tr>
    </table>

    <div class="spacer-12"></div>

    <div class="subheading underline">Notes to the collateral:</div>
    <div>{{collateral.notes}}</div>

    <div class="spacer-20"></div>

    <div class="center bold" style="font-size:18px; margin-bottom:6px;">Facilities at other banks:</div>
    <table class="tight">
      <tr class="green">
        <th style="width:13%;">Facility i.n.o</th>
        <th style="width:9%;">Loan Type</th>
        <th style="width:9%;">Reference Nr. (if any)</th>
        <th style="width:8%;">Name of Institution</th>
        <th style="width:9%;">Limit</th>
        <th style="width:9%;">Balance</th>
        <th style="width:5%;">Rate</th>
        <th style="width:8%;">Installment</th>
        <th style="width:30%;">Security held at other bank for facility</th>
      </tr>
      {{#other_banks.rows}}
      <tr>
        <td>{{facility_name}}</td>
        <td>{{loan_type}}</td>
        <td>{{reference_no}}</td>
        <td>{{institution}}</td>
        <td class="right">{{limit}}</td>
        <td class="right">{{balance}}</td>
        <td class="right">{{rate}}</td>
        <td class="right">{{installment}}</td>
        <td>{{security}}</td>
      </tr>
      {{/other_banks.rows}}
      <tr class="green bold">
        <td></td>
        <td></td>
        <td></td>
        <td></td>
        <td class="right">{{other_banks.total_limit}}</td>
        <td class="right">{{other_banks.total_balance}}</td>
        <td class="right">{{other_banks.total_rate}}</td>
        <td class="right">{{other_banks.total_installment}}</td>
        <td></td>
      </tr>
    </table>

    <div class="spacer-20"></div>
    <div>Comments on facilities with other banks here</div>
    <div class="box">{{other_banks.comments}}</div>

    <div class="footer-note">Format by: Piet Steenkamp</div>
  </div>

  <!-- PAGE 5 -->
  <div class="page">
    <div class="section-bar">Business Financial Analysis</div>

    <div class="center bold" style="font-size:18px; margin-top:14px;">{{business.name}}</div>
    <div class="center bold underline" style="font-size:16px; margin-bottom:14px;">
      Annual Financials Dated: {{business.annual_financials_date}}
    </div>

    <table class="tight">
      <tr>
        <th style="width:16%;">INITIAL INPUT</th>
        <th colspan="3" class="grey">YEAR 2</th>
        <th colspan="3" class="grey">YEAR 3</th>
      </tr>
      <tr class="dark">
        <th></th>
        <th>Date</th>
        <th>Change Amount</th>
        <th>Change %</th>
        <th>Date</th>
        <th>Change Amount</th>
        <th>Change %</th>
      </tr>

      <tr><td class="green bold">Total Assets</td><td class="center">{{business.total_assets_y2_date}}</td><td class="right">{{business.total_assets_y2_change}}</td><td class="center">{{business.total_assets_y2_pct}}</td><td class="center">{{business.total_assets_y3_date}}</td><td class="right">{{business.total_assets_y3_change}}</td><td class="center">{{business.total_assets_y3_pct}}</td></tr>
      <tr><td class="light-green bold">Current</td><td>{{business.current_assets_y2_date}}</td><td>{{business.current_assets_y2_change}}</td><td>{{business.current_assets_y2_pct}}</td><td>{{business.current_assets_y3_date}}</td><td>{{business.current_assets_y3_change}}</td><td>{{business.current_assets_y3_pct}}</td></tr>
      <tr><td class="light-green bold">Non-Current</td><td>{{business.noncurrent_assets_y2_date}}</td><td>{{business.noncurrent_assets_y2_change}}</td><td>{{business.noncurrent_assets_y2_pct}}</td><td>{{business.noncurrent_assets_y3_date}}</td><td>{{business.noncurrent_assets_y3_change}}</td><td>{{business.noncurrent_assets_y3_pct}}</td></tr>

      <tr><td class="orange bold">Total Liabilities</td><td>{{business.total_liabilities_y2_date}}</td><td>{{business.total_liabilities_y2_change}}</td><td>{{business.total_liabilities_y2_pct}}</td><td>{{business.total_liabilities_y3_date}}</td><td>{{business.total_liabilities_y3_change}}</td><td>{{business.total_liabilities_y3_pct}}</td></tr>
      <tr><td class="orange bold">Current</td><td>{{business.current_liabilities_y2_date}}</td><td>{{business.current_liabilities_y2_change}}</td><td>{{business.current_liabilities_y2_pct}}</td><td>{{business.current_liabilities_y3_date}}</td><td>{{business.current_liabilities_y3_change}}</td><td>{{business.current_liabilities_y3_pct}}</td></tr>
      <tr><td class="orange bold">Non-Current</td><td>{{business.noncurrent_liabilities_y2_date}}</td><td>{{business.noncurrent_liabilities_y2_change}}</td><td>{{business.noncurrent_liabilities_y2_pct}}</td><td>{{business.noncurrent_liabilities_y3_date}}</td><td>{{business.noncurrent_liabilities_y3_change}}</td><td>{{business.noncurrent_liabilities_y3_pct}}</td></tr>

      <tr><td class="blue bold">Equity</td><td>{{business.equity_y2_date}}</td><td>{{business.equity_y2_change}}</td><td>{{business.equity_y2_pct}}</td><td>{{business.equity_y3_date}}</td><td>{{business.equity_y3_change}}</td><td>{{business.equity_y3_pct}}</td></tr>
      <tr><td class="bold">M/E</td><td>{{business.me_y2_date}}</td><td>{{business.me_y2_change}}</td><td>{{business.me_y2_pct}}</td><td>{{business.me_y3_date}}</td><td>{{business.me_y3_change}}</td><td>{{business.me_y3_pct}}</td></tr>

      <tr><td colspan="7" style="border:none; height:12px;"></td></tr>

      <tr><td class="bold">Inventory / Stock</td><td>{{business.inventory_y2_date}}</td><td>{{business.inventory_y2_change}}</td><td>{{business.inventory_y2_pct}}</td><td>{{business.inventory_y3_date}}</td><td>{{business.inventory_y3_change}}</td><td>{{business.inventory_y3_pct}}</td></tr>
      <tr><td class="bold">Debtors / Acc. Receivable</td><td>{{business.debtors_y2_date}}</td><td>{{business.debtors_y2_change}}</td><td>{{business.debtors_y2_pct}}</td><td>{{business.debtors_y3_date}}</td><td>{{business.debtors_y3_change}}</td><td>{{business.debtors_y3_pct}}</td></tr>
      <tr><td class="bold">Creditors / Acc. Payable</td><td>{{business.creditors_y2_date}}</td><td>{{business.creditors_y2_change}}</td><td>{{business.creditors_y2_pct}}</td><td>{{business.creditors_y3_date}}</td><td>{{business.creditors_y3_change}}</td><td>{{business.creditors_y3_pct}}</td></tr>

      <tr><td colspan="7" style="border:none; height:12px;"></td></tr>

      <tr><td class="bold">Turnover</td><td>{{business.turnover_y2_date}}</td><td>{{business.turnover_y2_change}}</td><td>{{business.turnover_y2_pct}}</td><td>{{business.turnover_y3_date}}</td><td>{{business.turnover_y3_change}}</td><td>{{business.turnover_y3_pct}}</td></tr>
      <tr><td class="bold">Other Income</td><td>{{business.other_income_y2_date}}</td><td>{{business.other_income_y2_change}}</td><td>{{business.other_income_y2_pct}}</td><td>{{business.other_income_y3_date}}</td><td>{{business.other_income_y3_change}}</td><td>{{business.other_income_y3_pct}}</td></tr>
      <tr><td class="bold">Cost of Sales</td><td>{{business.cost_sales_y2_date}}</td><td>{{business.cost_sales_y2_change}}</td><td>{{business.cost_sales_y2_pct}}</td><td>{{business.cost_sales_y3_date}}</td><td>{{business.cost_sales_y3_change}}</td><td>{{business.cost_sales_y3_pct}}</td></tr>
      <tr><td class="bold">GP</td><td>{{business.gp_y2_date}}</td><td>{{business.gp_y2_change}}</td><td>{{business.gp_y2_pct}}</td><td>{{business.gp_y3_date}}</td><td>{{business.gp_y3_change}}</td><td>{{business.gp_y3_pct}}</td></tr>
      <tr><td class="bold">NPBT</td><td>{{business.npbt_y2_date}}</td><td>{{business.npbt_y2_change}}</td><td>{{business.npbt_y2_pct}}</td><td>{{business.npbt_y3_date}}</td><td>{{business.npbt_y3_change}}</td><td>{{business.npbt_y3_pct}}</td></tr>
      <tr><td class="bold">NPAT</td><td>{{business.npat_y2_date}}</td><td>{{business.npat_y2_change}}</td><td>{{business.npat_y2_pct}}</td><td>{{business.npat_y3_date}}</td><td>{{business.npat_y3_change}}</td><td>{{business.npat_y3_pct}}</td></tr>
      <tr><td class="bold">NPAT + Deprec</td><td>{{business.npat_deprec_y2_date}}</td><td>{{business.npat_deprec_y2_change}}</td><td>{{business.npat_deprec_y2_pct}}</td><td>{{business.npat_deprec_y3_date}}</td><td>{{business.npat_deprec_y3_change}}</td><td>{{business.npat_deprec_y3_pct}}</td></tr>
      <tr><td class="bold">Depreciation</td><td>{{business.depreciation_y2_date}}</td><td>{{business.depreciation_y2_change}}</td><td>{{business.depreciation_y2_pct}}</td><td>{{business.depreciation_y3_date}}</td><td>{{business.depreciation_y3_change}}</td><td>{{business.depreciation_y3_pct}}</td></tr>
      <tr><td class="bold">Interest paid</td><td>{{business.interest_paid_y2_date}}</td><td>{{business.interest_paid_y2_change}}</td><td>{{business.interest_paid_y2_pct}}</td><td>{{business.interest_paid_y3_date}}</td><td>{{business.interest_paid_y3_change}}</td><td>{{business.interest_paid_y3_pct}}</td></tr>

      <tr><td colspan="7" style="border:none; height:12px;"></td></tr>

      <tr>
        <td class="black bold">RATIO CALCULATIONS</td>
        <td colspan="6"></td>
      </tr>
      <tr><td class="bold">Solvency Ratio</td><td>{{business.solvency_y1}}</td><td>{{business.solvency_y2}}</td><td>{{business.solvency_chg_y2}}</td><td>{{business.solvency_y3}}</td><td>{{business.solvency_chg_y3}}</td><td>{{business.solvency_chg_pct}}</td></tr>
      <tr><td class="bold">Gearing / Debt Ratio</td><td>{{business.gearing_y1}}</td><td>{{business.gearing_y2}}</td><td>{{business.gearing_chg_y2}}</td><td>{{business.gearing_y3}}</td><td>{{business.gearing_chg_y3}}</td><td>{{business.gearing_chg_pct}}</td></tr>
      <tr><td class="bold">Current / Liquidity Ratio</td><td>{{business.current_ratio_y1}}</td><td>{{business.current_ratio_y2}}</td><td>{{business.current_ratio_chg_y2}}</td><td>{{business.current_ratio_y3}}</td><td>{{business.current_ratio_chg_y3}}</td><td>{{business.current_ratio_chg_pct}}</td></tr>
      <tr><td class="bold">Equity Ratio</td><td>{{business.equity_ratio_y1}}</td><td>{{business.equity_ratio_y2}}</td><td>{{business.equity_ratio_chg_y2}}</td><td>{{business.equity_ratio_y3}}</td><td>{{business.equity_ratio_chg_y3}}</td><td>{{business.equity_ratio_chg_pct}}</td></tr>
      <tr><td class="bold">Interest Cover Ratio</td><td>{{business.interest_cover_y1}}</td><td>{{business.interest_cover_y2}}</td><td>{{business.interest_cover_chg_y2}}</td><td>{{business.interest_cover_y3}}</td><td>{{business.interest_cover_chg_y3}}</td><td>{{business.interest_cover_chg_pct}}</td></tr>
      <tr><td class="bold">Cash Flow Ratio</td><td>{{business.cash_flow_y1}}</td><td>{{business.cash_flow_y2}}</td><td>{{business.cash_flow_chg_y2}}</td><td>{{business.cash_flow_y3}}</td><td>{{business.cash_flow_chg_y3}}</td><td>{{business.cash_flow_chg_pct}}</td></tr>
      <tr><td class="bold">ROA</td><td>{{business.roa_y1}}</td><td>{{business.roa_y2}}</td><td>{{business.roa_chg_y2}}</td><td>{{business.roa_y3}}</td><td>{{business.roa_chg_y3}}</td><td>{{business.roa_chg_pct}}</td></tr>
      <tr><td class="bold">ROE</td><td>{{business.roe_y1}}</td><td>{{business.roe_y2}}</td><td>{{business.roe_chg_y2}}</td><td>{{business.roe_y3}}</td><td>{{business.roe_chg_y3}}</td><td>{{business.roe_chg_pct}}</td></tr>
      <tr><td class="bold">GP Margin</td><td>{{business.gp_margin_y1}}</td><td>{{business.gp_margin_y2}}</td><td>{{business.gp_margin_chg_y2}}</td><td>{{business.gp_margin_y3}}</td><td>{{business.gp_margin_chg_y3}}</td><td>{{business.gp_margin_chg_pct}}</td></tr>
      <tr><td class="bold">NP Margin</td><td>{{business.np_margin_y1}}</td><td>{{business.np_margin_y2}}</td><td>{{business.np_margin_chg_y2}}</td><td>{{business.np_margin_y3}}</td><td>{{business.np_margin_chg_y3}}</td><td>{{business.np_margin_chg_pct}}</td></tr>
    </table>

    <div class="subheading">Financial Discussion:</div>
    <div class="box">{{business.financial_discussion}}</div>

    <div class="section-bar">Individual: Income Statement &amp; Personal Balance Sheet</div>

    <div class="footer-note">Format by: Piet Steenkamp</div>
  </div>

  <!-- PAGE 6 -->
  <div class="page">
    <div class="center bold underline" style="font-size:18px; margin-top:8px;">{{borrower.client_group_name}}</div>

    <table class="tight" style="width:78%; margin: 10px auto 18px auto;">
      <tr>
        <th colspan="5" class="center">Comparitive Figures</th>
      </tr>
      <tr>
        <th>Date</th>
        <th>Date</th>
        <th>Date</th>
        <th>Date</th>
        <th>Date</th>
      </tr>
      <tr><td>Income<br />{{financials.comp_income_1}}</td><td>{{financials.comp_income_2}}</td><td>{{financials.comp_income_3}}</td><td>{{financials.comp_income_4}}</td><td>{{financials.comp_income_5}}</td></tr>
      <tr><td>Expenses<br />{{financials.comp_expenses_1}}</td><td>{{financials.comp_expenses_2}}</td><td>{{financials.comp_expenses_3}}</td><td>{{financials.comp_expenses_4}}</td><td>{{financials.comp_expenses_5}}</td></tr>
      <tr><td class="bold">Surplus / (Shortfall)<br />{{financials.comp_surplus_1}}</td><td>{{financials.comp_surplus_2}}</td><td>{{financials.comp_surplus_3}}</td><td>{{financials.comp_surplus_4}}</td><td>{{financials.comp_surplus_5}}</td></tr>
      <tr><td colspan="5" style="border:none; height:12px;"></td></tr>
      <tr><td>Assets<br />{{financials.comp_assets_1}}</td><td>{{financials.comp_assets_2}}</td><td>{{financials.comp_assets_3}}</td><td>{{financials.comp_assets_4}}</td><td>{{financials.comp_assets_5}}</td></tr>
      <tr><td>Liabilities<br />{{financials.comp_liabilities_1}}</td><td>{{financials.comp_liabilities_2}}</td><td>{{financials.comp_liabilities_3}}</td><td>{{financials.comp_liabilities_4}}</td><td>{{financials.comp_liabilities_5}}</td></tr>
      <tr><td class="bold">Surplus / (Shortfall)<br />{{financials.comp_nav_1}}</td><td>{{financials.comp_nav_2}}</td><td>{{financials.comp_nav_3}}</td><td>{{financials.comp_nav_4}}</td><td>{{financials.comp_nav_5}}</td></tr>
    </table>

    <ul>
      <li>The client's latest income statement indicates a monthly surplus of N$ {{financials.monthly_surplus}} after all expenses have been paid.</li>
      <li><span class="highlight">If the client's monthly surplus is substantial, please insert comments on your discussion with the client here w.r.t. how this surplus is saved or utilized. If not comments are to be made here, please delete this bullet point. (Also remove all highlights from the document)</span></li>
      <li>The latest signed PBS dated {{financials.pbs_date}} not older than 3 months, indicates that the client has a NAV surplus of N$ {{financials.nav_surplus}}.</li>
      <li>When applying a Managers Estimate, a NAV of N$ {{financials.managers_estimate_nav}} has been derived.</li>
    </ul>

    <div class="center bold" style="margin:18px 0;">(INSERT ACCOUNT PROFIT STATS HERE)</div>

    <div class="subheading underline">Acc. T/O Stats</div>
    <table class="no-border" style="width:60%;">
      <tr>
        <td>Account Credits</td>
        <td>: N$ {{account_stats.credits_per_year}} per year</td>
        <td>: N$ {{account_stats.credits_per_month}} per month average</td>
      </tr>
      <tr>
        <td>Account Debits</td>
        <td>: N$ {{account_stats.debits_per_year}} per year</td>
        <td>: N$ {{account_stats.debits_per_month}} per month average</td>
      </tr>
    </table>

    <div style="margin-top:12px;">
      Looking at the account turnover stats we can see that this is roughly in line with the income that the client has declared.
    </div>

    <div class="section-bar">Repayment Ability</div>

    <div style="margin:10px 0;">
      As per the table below, the proposed installment of the facilities requested will amount to <span class="bold">N$ {{repayment.proposed_installment}} per month.</span><br />
      When applying a stress test to Prime +2% on the same facility the installment comes to N$ {{repayment.stress_test_installment}} per month<br />
      Total monthly debt obligation with the stress tested installment amount to <span class="bold">N$ {{repayment.total_monthly_debt_obligation}} per month</span>
    </div>

    <div class="two-col">
      <div>
        <table class="tight calc-table">
          <tr>
            <th style="width:8%;">No</th>
            <th style="width:42%;">Description</th>
            <th style="width:35%;">Data</th>
            <th style="width:15%;">Calculation</th>
          </tr>
          <tr><td>1</td><td>Loan Amount</td><td class="right">{{repayment.loan_amount}}</td><td>input</td></tr>
          <tr><td>2</td><td>Deposit</td><td class="right">{{repayment.deposit}}</td><td>input</td></tr>
          <tr><td>3</td><td>Term (Months)</td><td class="right">{{repayment.term_months}}</td><td>input</td></tr>
          <tr><td>4</td><td>Interest Rate</td><td class="right">{{repayment.interest_rate}}</td><td>input</td></tr>
          <tr><td>5</td><td>Provision for charges</td><td class="right">{{repayment.provision_for_charges}}</td><td>input</td></tr>
          <tr><td>6</td><td class="bold">Finance Amount</td><td class="right bold">{{repayment.finance_amount}}</td><td>1+2</td></tr>
          <tr><td>7</td><td class="bold">Installment</td><td class="right bold" style="color:#d60000;">{{repayment.installment}}</td><td>3,4,6</td></tr>
          <tr><td>8</td><td>Deposit %</td><td class="right">{{repayment.deposit_percent}}</td><td>2/1</td></tr>
          <tr><td>9</td><td>Loan at end of period</td><td class="right">{{repayment.loan_end_period}}</td><td>3x7</td></tr>
          <tr><td>10</td><td>Interest Income</td><td class="right">{{repayment.interest_income}}</td><td>9-6</td></tr>
        </table>
      </div>

      <div>
        <table class="tight calc-table">
          <tr><th colspan="2" class="center highlight">STRESS TEST OF LOAN</th></tr>
          <tr><td>Loan Amount</td><td class="right">{{repayment.stress_loan_amount}}</td></tr>
          <tr><td>Deposit</td><td class="right">{{repayment.stress_deposit}}</td></tr>
          <tr><td>Term (Months)</td><td class="right">{{repayment.stress_term_months}}</td></tr>
          <tr><td class="highlight">Stress Tested +2%</td><td class="right">{{repayment.stress_rate}}</td></tr>
          <tr><td>Provision for charges</td><td class="right">{{repayment.stress_provision_for_charges}}</td></tr>
          <tr><td class="bold">Finance Amount</td><td class="right bold">{{repayment.stress_finance_amount}}</td></tr>
          <tr><td class="bold">Installment</td><td class="right bold" style="color:#d60000;">{{repayment.stress_installment}}</td></tr>
          <tr><td>Deposit %</td><td class="right">{{repayment.stress_deposit_percent}}</td></tr>
          <tr><td>Loan at end of period</td><td class="right">{{repayment.stress_loan_end_period}}</td></tr>
          <tr><td>Interest Income</td><td class="right">{{repayment.stress_interest_income}}</td></tr>
        </table>
      </div>
    </div>

    <div class="footer-note">Format by: Piet Steenkamp</div>
  </div>

  <!-- PAGE 7 -->
  <div class="page">
    <div class="center bold" style="font-size:18px;">Stress Test - All facilities held by client:</div>

    <table class="tight" style="width:78%; margin: 8px auto 0 auto;">
      <tr class="green">
        <th style="width:30%;">Account / Reference / Description</th>
        <th style="width:14%;">Current Outstanding Balance</th>
        <th style="width:14%;">Current Rate</th>
        <th style="width:12%;">Remaining Term</th>
        <th style="width:15%;">CALC: Current Installment</th>
        <th style="width:15%;">CALC: Stress Test installment (+2%)</th>
      </tr>
      {{#stress_table.rows}}
      <tr>
        <td>{{description}}</td>
        <td class="right">{{balance}}</td>
        <td class="right">{{current_rate}}</td>
        <td class="center">{{remaining_term}}</td>
        <td class="right light-green">{{current_installment}}</td>
        <td class="right light-green">{{stress_installment}}</td>
      </tr>
      {{/stress_table.rows}}
      <tr class="green bold">
        <td>Totals</td>
        <td class="right">{{stress_table.total_balance}}</td>
        <td></td>
        <td></td>
        <td class="right">{{stress_table.total_current_installment}}</td>
        <td class="right">{{stress_table.total_stress_installment}}</td>
      </tr>
    </table>

    <div class="bold" style="margin:2px auto 18px auto; width:78%;">
      Stress test impact: <span style="display:inline-block; min-width:80px; text-align:right;">{{stress_table.impact}}</span>
    </div>

    <div style="margin-top:12px;">
      <span class="bold">Disclaimer:</span>
      Please note that the figures in the table above might have been manipulated to some degree w.r.t. to the terms or rates to align with the current confirmed installment that the client is servicing. The information is merely to give an indication of the changes in installment in the event of unexpected increased interest rate hikes. Please do not consider the terms nor the rates of other banks or vehicles with RV's as accurate, as we only have a few parameters available when making these calculations.
    </div>

    <div style="margin-top:18px;">
      Having perused the client's income statement in the previous section, I am confident that the client will be able to service the additional installment and will still have a monthly surplus of N$ {{repayment.remaining_surplus}} after the loan installment and existing debt has been paid.
    </div>

    <div class="section-bar">Previous Approval Conditions</div>
    <div class="box">
      {{previous_conditions.commentary}}
    </div>

    <div class="section-bar">Recommendation &amp; Motivation</div>

    <div style="margin-top:14px;">
      Based on the information provided, I recommend the approval of the facility as sought and base the recommendation on the following factors:
    </div>

    <ol style="margin-top:10px;">
      <li><span class="bold">Affordability:</span> A thorough analysis of the client's financial position indicates that they have sufficient income to comfortably meet the proposed repayment obligations.</li>
      <li><span class="bold">Strong Balance Sheet:</span> The client possesses a strong balance sheet with assets that can serve as collateral.</li>
      <li><span class="bold">Clean Credit Record:</span> The client has maintained a clean credit record, demonstrating a responsible approach to credit management.</li>
      <li><span class="bold">Primary Banking Relationship:</span> The client has expressed their intent to establish NBN as their primary bank.</li>
      <li><span class="bold">Stable Employment and Income:</span> The client's stable employment history and consistent income source provide reassurance regarding their ability to meet the repayment obligations.</li>
    </ol>

    <div class="footer-note">Format by: Piet Steenkamp</div>
  </div>

  <!-- PAGE 8 -->
  <div class="page">
    <div class="spacer-20"></div>

    <div class="bold">Fees &amp; Charges:</div>
    <div class="spacer-8"></div>
    <table class="no-border" style="width:65%;">
      <tr><td>OD Application Fee</td><td>: N$ {{fees.od_application_fee}} (Private Banking <span class="bold">Arrangement Fee</span>)</td></tr>
      <tr><td>OD Review Fee</td><td>: N$ {{fees.od_review_fee}} (Private Banking <span class="bold">Review Fee</span>)</td></tr>
      <tr><td>Temp OD Fee</td><td>: N$ {{fees.temp_od_fee}}</td></tr>
      <tr><td>ABF / PL Fee</td><td>: N$ {{fees.abf_pl_fee}}</td></tr>
      <tr><td>Credit Card Fee</td><td>: N$ {{fees.credit_card_fee}} annually (VISA Platinum)</td></tr>
    </table>

    <div class="spacer-20"></div>
    <div class="bold">{{consultant.name}}</div>
    <div class="bold">Relationship Manager</div>

    <div class="footer-note">Format by: Piet Steenkamp</div>
  </div>

  <!-- SIGNATURE PAGE -->
  <div class="page">
    <div class="section-bar">Client Declaration &amp; Signatures</div>

    <div style="margin: 12px 0; font-size: 12px;">
      I, the undersigned, hereby confirm that all information provided in this Vehicle Asset Finance application is true, accurate and complete to the best of my knowledge. I confirm that all documents submitted are authentic and have not been altered or falsified. I authorise Nedbank Namibia Limited to conduct any enquiries deemed necessary to process this application and I authorise a debit order against the account specified in this application for the monthly instalment amount as agreed.
    </div>

    <table class="tight" style="margin-top: 16px;">
      <tr>
        <td style="width: 50%; vertical-align: bottom; padding-bottom: 4px;">
          <div class="bold">Applicant Signature:</div>
          <div style="min-height: 80px; border: 1px solid #aaa; padding: 4px; margin-top: 6px; background: #fafafa;">
            {{{signatures.signatures_applicant_signature}}}
          </div>
          <div style="margin-top: 6px;">
            <span class="bold">Name:</span> {{applicant.identity_first_name}} {{applicant.identity_last_name}}
          </div>
          <div style="margin-top: 4px;">
            <span class="bold">ID Number:</span> {{applicant.identity_id_number}}
          </div>
          <div style="margin-top: 4px;">
            <span class="bold">Date:</span> {{applicant.signatures_applicant_signature_date}}
          </div>
        </td>
        <td style="width: 50%; vertical-align: bottom; padding-bottom: 4px;">
          <div class="bold">Consultant / Banker Signature:</div>
          <div style="min-height: 80px; border: 1px solid #aaa; padding: 4px; margin-top: 6px; background: #fafafa;">
            {{{signatures.signatures_consultant_signature}}}
          </div>
          <div style="margin-top: 6px;">
            <span class="bold">Name:</span> {{consultant.name}}
          </div>
          <div style="margin-top: 4px;">
            <span class="bold">Staff Code:</span> {{applicant.banker_info_banker_cc_number}}
          </div>
          <div style="margin-top: 4px;">
            <span class="bold">Date:</span> {{applicant.signatures_consultant_signature_date}}
          </div>
        </td>
      </tr>
    </table>

    <div class="footer-note">Format by: Piet Steenkamp</div>
  </div>

  <!-- PAGE 9 -->
  <div class="page">
    <div class="section-bar">Credit Recommendation:</div>
    <div class="box">{{credit_recommendation.text}}</div>

    <div class="section-bar">Credit Decision</div>
    <div style="padding:12px 8px 0 8px;">
      <div style="font-size:18px;">Decision: {{decision.status}}</div>

      <div class="spacer-20"></div>
      <div class="signature-line" style="width:170px;"></div>
      <div style="font-size:16px;">Manager: Credit</div>
      <div style="font-size:16px;">Date: {{decision.decision_date}}</div>
    </div>
  </div>

</body>
</html>`;

async function main() {
  console.log('Starting signature template seeding...');

  if (!AppDataSource.isInitialized) {
    await AppDataSource.initialize();
  }

  try {
    // Seed Funeral Cover template
    console.log('\n1. Seeding Funeral Cover signature template...');
    const funeralExists = await AppDataSource.query(
      'SELECT TOP 1 id FROM signature_templates WHERE product_key=@0 AND template_key=@1',
      ['funeral_cover', 'applicant_declaration']
    );

    if (funeralExists.length > 0) {
      console.log('   ⚠️  Funeral Cover template already exists, updating...');
      await AppDataSource.query(
        'UPDATE signature_templates SET template_html=@0, required_fields=@1, updated_at=GETUTCDATE() WHERE product_key=@2 AND template_key=@3',
        [
          FUNERAL_COVER_TEMPLATE,
          JSON.stringify(['declaration.signature', 'declaration.signature_date']),
          'funeral_cover',
          'applicant_declaration',
        ]
      );
      console.log('   ✅ Updated Funeral Cover template');
    } else {
      await AppDataSource.query(
        'INSERT INTO signature_templates (product_key, template_key, doc_key, template_html, required_fields, is_active) VALUES (@0, @1, @2, @3, @4, @5)',
        [
          'funeral_cover',
          'applicant_declaration',
          'signature_applicant_declaration',
          FUNERAL_COVER_TEMPLATE,
          JSON.stringify(['declaration.signature', 'declaration.signature_date']),
          1,
        ]
      );
      console.log('   ✅ Created Funeral Cover template');
    }

    // Seed Personal Loan template
    console.log('\n2. Seeding Personal Loan signature template...');
    const loanExists = await AppDataSource.query(
      'SELECT TOP 1 id FROM signature_templates WHERE product_key=@0 AND template_key=@1',
      ['personal_loan', 'loan_agreement']
    );

    if (loanExists.length > 0) {
      console.log('   ⚠️  Personal Loan template already exists, updating...');
      await AppDataSource.query(
        'UPDATE signature_templates SET template_html=@0, required_fields=@1, updated_at=GETUTCDATE() WHERE product_key=@2 AND template_key=@3',
        [
          PERSONAL_LOAN_TEMPLATE,
          JSON.stringify(['declaration.signature']),
          'personal_loan',
          'loan_agreement',
        ]
      );
      console.log('   ✅ Updated Personal Loan template');
    } else {
      await AppDataSource.query(
        'INSERT INTO signature_templates (product_key, template_key, doc_key, template_html, required_fields, is_active) VALUES (@0, @1, @2, @3, @4, @5)',
        [
          'personal_loan',
          'loan_agreement',
          'signature_loan_agreement',
          PERSONAL_LOAN_TEMPLATE,
          JSON.stringify(['declaration.signature']),
          1,
        ]
      );
      console.log('   ✅ Created Personal Loan template');
    }

    // Seed Vehicle Asset Finance (VAF) template
    console.log('\n3. Seeding Vehicle Asset Finance (VAF) signature template...');
    const vafExists = await AppDataSource.query(
      'SELECT TOP 1 id FROM signature_templates WHERE product_key=@0 AND template_key=@1',
      ['vehicle_finance', 'vaf_application']
    );

    if (vafExists.length > 0) {
      console.log('   ⚠️  VAF template already exists, updating...');
      await AppDataSource.query(
        'UPDATE signature_templates SET template_html=@0, required_fields=@1, updated_at=GETUTCDATE() WHERE product_key=@2 AND template_key=@3',
        [
          VAF_TEMPLATE,
          JSON.stringify(['signatures.applicant_signature', 'signatures.applicant_signature_date']),
          'vehicle_finance',
          'vaf_application',
        ]
      );
      console.log('   ✅ Updated VAF template');
    } else {
      await AppDataSource.query(
        'INSERT INTO signature_templates (product_key, template_key, doc_key, template_html, required_fields, is_active) VALUES (@0, @1, @2, @3, @4, @5)',
        [
          'vehicle_finance',
          'vaf_application',
          'signature_vaf_application',
          VAF_TEMPLATE,
          JSON.stringify(['signatures.applicant_signature', 'signatures.applicant_signature_date']),
          1,
        ]
      );
      console.log('   ✅ Created VAF template');
    }

    // Verify templates
    const allTemplates = await AppDataSource.query(
      'SELECT id, product_key, template_key, doc_key, is_active FROM signature_templates ORDER BY product_key, template_key'
    );

    console.log('\n=== All Signature Templates ===');
    for (const tmpl of allTemplates) {
      console.log(
        `  - ${tmpl.product_key} / ${tmpl.template_key} → ${tmpl.doc_key} (${tmpl.is_active ? 'active' : 'inactive'})`
      );
    }

    console.log('\n🎉 Signature template seeding completed successfully!');
  } catch (error: any) {
    console.error('\n❌ Script failed:', error);
    process.exit(1);
  } finally {
    if (AppDataSource.isInitialized) await AppDataSource.destroy();
  }
}

if (require.main === module) {
  main().catch((error) => {
    console.error('Unhandled error in main:', error);
    process.exit(1);
  });
}

export { main as seedSignatureTemplates };

