export default async function handler(req, res) {
  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  const { zip } = req.query;
  if (!zip || !/^\d{5}$/.test(zip)) {
    return res.status(400).json({ error: 'Valid 5-digit zip code required' });
  }

  const apiKey = process.env.GOOGLE_CIVIC_API_KEY;
  if (!apiKey) {
    return res.status(503).json({ error: 'Google Civic API key not configured' });
  }

  try {
    const url = `https://www.googleapis.com/civicinfo/v2/representatives?address=${zip}&key=${apiKey}`;
    const response = await fetch(url);

    if (!response.ok) {
      const err = await response.json().catch(() => ({}));
      return res.status(response.status).json({ error: err.error?.message || 'Civic API error' });
    }

    const data = await response.json();
    const officials = [];

    if (data.offices && data.officials) {
      for (const office of data.offices) {
        for (const idx of office.officialIndices) {
          const person = data.officials[idx];
          officials.push({
            name: person.name,
            title: office.name,
            party: person.party || '',
            email: person.emails?.[0] || null,
            phone: person.phones?.[0] || null,
            photoUrl: person.photoUrl || null
          });
        }
      }
    }

    return res.status(200).json({ officials });
  } catch (e) {
    return res.status(500).json({ error: 'Failed to lookup representatives' });
  }
}
