// Lists the models a saved AI provider offers ("Test connection").
// The API key is sent only to the saved endpoint: a redirect is treated as a
// failure so the Authorization header can never follow one to another host.
const { describeProviderFailure } = require('./provider-vault.cjs');

async function discoverProviderModels({ provider, apiKey, fetcher = fetch, timeoutMs = 15000 }) {
  if (!provider || typeof provider.baseUrl !== 'string') throw new Error('Provider was not found');
  let response;
  try {
    response = await fetcher(`${provider.baseUrl}/models`, {
      method: 'GET',
      redirect: 'error',
      headers: apiKey ? { Authorization: `Bearer ${apiKey}` } : {},
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    throw describeProviderFailure(error, provider.baseUrl);
  }
  if (!response.ok) throw new Error(`Provider request failed (HTTP ${response.status})`);
  const body = await response.json();
  if (!body || !Array.isArray(body.data)) throw new Error('Provider returned an unsupported model list');
  return body.data.filter(model => model && typeof model.id === 'string').slice(0, 500).map(model => model.id);
}

module.exports = { discoverProviderModels };
