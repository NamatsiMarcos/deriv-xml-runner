module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  try {
    const { code, code_verifier, redirect_uri } = req.body || {};
    if (!code || !code_verifier || redirect_uri !== 'https://deriv-xml-runner-git-feature-digit-scanner-marcos-5510.vercel.app/') {
      return res.status(400).json({ error: 'Invalid OAuth callback data.' });
    }
    const body = new URLSearchParams({
      grant_type: 'authorization_code',
      client_id: '35inW2KGRSBrHgANp1Wce',
      code,
      code_verifier,
      redirect_uri
    });
    const upstream = await fetch('https://auth.deriv.com/oauth2/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body
    });
    const data = await upstream.json();
    if (!upstream.ok || !data.access_token) {
      return res.status(400).json({ error: data.error_description || data.error || 'Deriv token exchange failed.' });
    }
    return res.status(200).json({ access_token: data.access_token, expires_in: data.expires_in });
  } catch (error) {
    return res.status(500).json({ error: 'Unable to complete Deriv sign-in.' });
  }
};
