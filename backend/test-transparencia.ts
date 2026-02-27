import { importTransparencia } from './src/importers/transparencia.importer';

async function test() {
    console.log("Testing Transparência Import...");
    const job = await importTransparencia({ year: 2025, month: 11, skipDownload: false });
    console.log("Job Output:", JSON.stringify(job, null, 2));
}

test().catch(console.error);
