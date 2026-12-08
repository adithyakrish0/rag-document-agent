/**
 * Builds the committed demo corpus in public/demo.
 *
 * These are condensed, clearly-labelled demo summaries of public Kerala
 * Startup Mission scheme material. Figures are illustrative and must not be
 * read as official terms — the app cites them as demo documents.
 *
 *   npm run demo:pdfs
 */
import { mkdirSync } from 'node:fs';
import { createWriteStream } from 'node:fs';
import path from 'node:path';

import PDFDocument from 'pdfkit';

type DemoPage = { heading: string; paragraphs: string[]; bullets?: string[] };

type DemoDoc = {
  file: string;
  title: string;
  subtitle: string;
  pages: DemoPage[];
};

const DOCS: DemoDoc[] = [
  {
    file: 'ksum-seed-fund-demo-summary.pdf',
    title: 'KSUM Seed Fund',
    subtitle: 'Demo summary · Kerala Startup Mission',
    pages: [
      {
        heading: '1. What the Seed Fund is',
        paragraphs: [
          'The Kerala Startup Mission (KSUM) Seed Fund is an early-stage grant for product startups registered in Kerala. It is intended to help a startup move from a working prototype to a market-ready product with paying customers.',
          'This document is a demo summary written for the Document Agent portfolio project. Amounts, timelines and conditions are illustrative and condensed from public KSUM material; always confirm details with KSUM before applying.',
        ],
        bullets: [
          'Maximum grant: Rs 25 lakh per startup, released in three tranches.',
          'First tranche of Rs 10 lakh is released on approval and signing of the grant agreement.',
          'Second and third tranches of Rs 7.5 lakh each are milestone-linked.',
          'The grant is equity-free and does not dilute founder shareholding.',
          'Grant money may be used for product development, testing, certification and market validation.',
        ],
      },
      {
        heading: '2. Eligibility',
        paragraphs: [
          'The Seed Fund is open to startups that have been incorporated for less than five years and have a registered office in Kerala. The startup must be recognised under the Kerala Startup Policy or hold DPIIT recognition.',
        ],
        bullets: [
          'At least one founder must be a full-time employee of the company.',
          'Annual turnover in the previous financial year must be below Rs 1 crore.',
          'The startup must have a working prototype or a minimum viable product.',
          'Previous KSUM grants must have been closed with utilisation certificates filed.',
          'A startup may receive the Seed Fund only once.',
        ],
      },
      {
        heading: '3. How to apply, timeline and documents',
        paragraphs: [
          'Applications are accepted through the KSUM online portal in monthly cycles. A screening committee reviews eligibility, and shortlisted startups present to an evaluation committee.',
        ],
        bullets: [
          'Stage 1: online application and document check (7 working days).',
          'Stage 2: screening committee review (10 working days).',
          'Stage 3: pitch to the evaluation committee (within 30 days of screening).',
          'Stage 4: grant agreement and first tranche release (15 working days after approval).',
          'Total time from submission to first tranche: typically 8 to 10 weeks.',
        ],
        paragraphsAfter: [
          'Documents required: certificate of incorporation, DPIIT or KSUM recognition certificate, GST registration, PAN, audited financials for the last financial year, a three-year business plan, a product demo video, and founder KYC.',
        ],
      } as DemoPage & { paragraphsAfter: string[] },
    ],
  },
  {
    file: 'kerala-startup-policy-demo-summary.pdf',
    title: 'Kerala Startup Policy',
    subtitle: 'Demo summary · Government of Kerala, 2015 policy as amended',
    pages: [
      {
        heading: '1. Objective and definitions',
        paragraphs: [
          'The Kerala Startup Policy aims to create a supportive ecosystem for technology startups in the state by simplifying registration, improving access to infrastructure and providing financial incentives.',
          'Under the policy, a startup is an entity incorporated for less than ten years with an annual turnover below Rs 100 crore, working on innovation, development or improvement of products, processes or services with a scalable business model.',
        ],
      },
      {
        heading: '2. Benefits for recognised startups',
        paragraphs: [
          'Startups recognised under the policy receive a package of operational benefits that reduce the cost of the first two years.',
        ],
        bullets: [
          'Self-certification for eight labour and environmental laws.',
          'Exemption from prior permission for land use conversion in notified startup zones.',
          '25% subsidy on patent filing costs, capped at Rs 2 lakh per patent.',
          'Preference in government procurement for products with a valid proof of concept.',
          'Access to KSUM incubators with subsidised desks and lab facilities.',
          'Free participation in state trade missions and demo days.',
        ],
      },
      {
        heading: '3. Recognition, validity and process',
        paragraphs: [
          'Recognition is granted by the Kerala Startup Mission through an online application and is valid for three years, renewable once. A recognised startup must report any change in ownership or registered address within 30 days.',
        ],
        bullets: [
          'Apply through the KSUM portal with incorporation certificate, PAN and a one-page product description.',
          'Recognition is normally decided within 21 working days.',
          'Startups must file an annual return to keep recognition active.',
          'Recognition can be revoked for misrepresentation or for missing two consecutive annual returns.',
        ],
      },
    ],
  },
  {
    file: 'ksum-innovation-grant-demo-summary.pdf',
    title: 'KSUM Innovation Grant',
    subtitle: 'Demo summary · Kerala Startup Mission',
    pages: [
      {
        heading: '1. Purpose and grant size',
        paragraphs: [
          'The KSUM Innovation Grant supports very early-stage teams that need money to validate a technical idea before they are ready for the Seed Fund. It is designed for prototype building, not for scaling sales.',
          'This is a demo summary for the Document Agent project. The figures are illustrative and condensed from public material.',
        ],
        bullets: [
          'Maximum grant: Rs 5 lakh per team.',
          'Released in two tranches: Rs 3 lakh on approval, Rs 2 lakh after a prototype review.',
          'Equity-free; no repayment is required if milestones are met.',
          'Eligible costs: components, cloud credits, prototyping, testing and IP filing.',
        ],
      },
      {
        heading: '2. Eligibility and evaluation',
        paragraphs: [
          'The Innovation Grant is open to student teams, first-time founders and companies incorporated in Kerala within the last two years. A team does not need DPIIT recognition, but it must show a technical founder and a demonstrable plan for a prototype.',
        ],
        bullets: [
          'At least two team members, one of them technical.',
          'A clear problem statement and a four-month prototype plan.',
          'No previous Innovation Grant for the same idea.',
          'Evaluation: 40% problem clarity, 30% technical feasibility, 20% team capability, 10% budget realism.',
          'Selected teams get a mentor from the KSUM mentor pool.',
        ],
      },
      {
        heading: '3. Process and timeline',
        paragraphs: [
          'Applications are reviewed every two months. Shortlisted teams present a ten-minute demo to a three-member panel.',
        ],
        bullets: [
          'Submit the online form with a prototype plan and a budget breakdown.',
          'Screening result within 15 working days.',
          'Panel presentation within 30 days of screening.',
          'First tranche within 10 working days of selection.',
          'Prototype review at month four; second tranche released after review.',
        ],
        paragraphsAfter: [
          'Documents required: team identification, institution or incorporation proof, budget sheet, and a signed undertaking that the grant will be used only for the approved prototype.',
        ],
      } as DemoPage & { paragraphsAfter: string[] },
    ],
  },
];

async function writePdf(doc: DemoDoc, outputDir: string): Promise<void> {
  const filePath = path.join(outputDir, doc.file);

  await new Promise<void>((resolve, reject) => {
    const pdf = new PDFDocument({
      size: 'A4',
      margins: { top: 64, bottom: 64, left: 64, right: 64 },
      info: { Title: doc.title, Author: 'Document Agent demo corpus', Subject: doc.subtitle },
    });
    const stream = createWriteStream(filePath);
    stream.on('finish', () => resolve());
    stream.on('error', reject);
    pdf.pipe(stream);

    doc.pages.forEach((page, pageIndex) => {
      if (pageIndex > 0) {
        // Only break when the current page is genuinely getting full; if the
        // previous section already spilled over, reuse that fresh page instead
        // of leaving a near-empty one behind.
        const remaining = pdf.page.height - pdf.page.margins.bottom - pdf.y;
        if (remaining < 260) pdf.addPage();
        else pdf.moveDown(1.2);
      }

      if (pageIndex === 0) {
        pdf.fillColor('#6d28d9').font('Helvetica-Bold').fontSize(10).text('Demo corpus · Document Agent');
        pdf.moveDown(0.4);
        pdf.fillColor('#111111').fontSize(24).text(doc.title);
        pdf.moveDown(0.2);
        pdf.fillColor('#555555').font('Helvetica').fontSize(11).text(doc.subtitle);
        pdf.moveDown(0.3);
        pdf
          .fillColor('#777777')
          .fontSize(8.5)
          .text('Illustrative demo document. Not an official KSUM publication.');
        pdf.moveDown(1);
      }

      pdf.fillColor('#111111').font('Helvetica-Bold').fontSize(14).text(page.heading);
      pdf.moveDown(0.5);

      pdf.fillColor('#222222').font('Helvetica').fontSize(10.5);
      for (const paragraph of page.paragraphs) {
        pdf.text(paragraph, { lineGap: 3, align: 'left' });
        pdf.moveDown(0.5);
      }

      if (page.bullets && page.bullets.length > 0) {
        for (const bullet of page.bullets) {
          pdf.text(`•  ${bullet}`, { indent: 4, lineGap: 2.5 });
          pdf.moveDown(0.25);
        }
        pdf.moveDown(0.4);
      }

      const extra = (page as DemoPage & { paragraphsAfter?: string[] }).paragraphsAfter;
      if (extra) {
        for (const paragraph of extra) {
          pdf.text(paragraph, { lineGap: 3 });
          pdf.moveDown(0.5);
        }
      }

      // Keep the footer inside the bottom margin, otherwise pdfkit inserts an
      // extra page for it and the corpus ends up half blank.
      pdf
        .fillColor('#999999')
        .font('Helvetica')
        .fontSize(8)
        .text(`${doc.title} — page ${pageIndex + 1} of ${doc.pages.length}`, 64, 752, {
          width: 467,
          align: 'center',
          lineBreak: false,
        });
    });

    pdf.end();
  });

  console.log(`wrote ${path.relative(process.cwd(), filePath)}`);
}

async function main(): Promise<void> {
  const outputDir = path.join(process.cwd(), 'public', 'demo');
  mkdirSync(outputDir, { recursive: true });
  for (const doc of DOCS) {
    await writePdf(doc, outputDir);
  }
  console.log(`\n${DOCS.length} demo PDFs ready in public/demo`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
