'use client';
import { useState } from 'react';
import { api } from '@/lib/client';

export function ConnectAssistant() {
  const [config, setConfig] = useState('');
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState('');

  async function create() {
    try {
      const { token } = await api<{ token: string }>('/api/me/mcp-token', 'POST');
      const server = { url: `${window.location.origin}/mcp`, headers: { Authorization: `Bearer ${token}` } };
      setConfig(JSON.stringify({ mcpServers: { twiggy: server } }, null, 2));
      setError('');
    } catch (problem) {
      setError((problem as Error).message);
    }
  }
  async function copy() {
    await navigator.clipboard.writeText(config);
    setCopied(true);
  }

  return (
    <section className="grid gap-3 border-t border-line pt-8">
      <h2 className="font-display text-xl font-bold">Order from another assistant</h2>
      <p className="text-muted">Create a token and paste the config into Cursor or any app that supports MCP. The token works for 60 days and orders as you, so keep it private.</p>
      {config && <pre className="overflow-x-auto rounded-lg border border-line bg-card p-4 text-sm">{config}</pre>}
      {error && <p role="alert" className="text-mirch">{error}</p>}
      <div className="flex gap-3">
        <button className="btn-main" onClick={create}>{config ? 'Create another token' : 'Create token'}</button>
        {config && <button className="btn-quiet" onClick={copy}>{copied ? 'Copied' : 'Copy config'}</button>}
      </div>
    </section>
  );
}
