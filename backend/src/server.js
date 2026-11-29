import "dotenv/config";
import app from "./app.js";

const PORT = process.env.PORT || 5000;

app.listen(PORT, async () => {
  console.log(`Journiq API running on port ${PORT}`);

  // Tell the developer straight away if Supabase cannot be reached
  const url = process.env.SUPABASE_URL;
  if (!url || url.includes('your_supabase') || url.includes('YOUR_PROJECT')) {
    console.error('✗ SUPABASE_URL is not set in backend/.env');
    return;
  }
  try {
    const r = await fetch(`${url}/auth/v1/health`, {
      headers: { apikey: process.env.SUPABASE_ANON_KEY || '' },
      signal: AbortSignal.timeout(5000),
    });
    console.log(r.ok ? '✓ Supabase reachable' : `✗ Supabase answered with status ${r.status} (check SUPABASE_ANON_KEY)`);
  } catch (err) {
    console.error(`✗ Cannot reach Supabase at ${url} (${err.cause?.code || err.message}).`);
    console.error('  Login and signup will fail until this is fixed. Check your internet/DNS and that the Supabase project is not paused.');
  }
});
