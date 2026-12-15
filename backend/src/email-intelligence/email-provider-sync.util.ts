import { BadGatewayException } from '@nestjs/common';

export interface RawProviderEmail {
  providerMessageId: string;
  threadId?: string;
  subject: string;
  senderName?: string;
  senderEmail: string;
  receivedAt: Date;
  snippet?: string;
  rawBody: string;
  hasAttachments: boolean;
  attachmentNames: string[];
}

export interface IncrementalSyncOutput {
  addedMessages: RawProviderEmail[];
  deletedMessageIds: string[];
  nextCursor: string | null;
}

function decodeBase64Url(input: string): string {
  try {
    const padded = input.replace(/-/g, '+').replace(/_/g, '/');
    return Buffer.from(padded, 'base64').toString('utf8');
  } catch {
    return '';
  }
}

function parseFromHeader(fromRaw: string): { name?: string; email: string } {
  const match = fromRaw.match(/^(?:"?([^"<]+)"?\s*)?<([^>]+)>$/);
  if (match) {
    return {
      name: match[1]?.trim() || undefined,
      email: match[2].trim().toLowerCase(),
    };
  }
  return { email: fromRaw.trim().toLowerCase() || 'unknown@sender.local' };
}

function extractGmailBodyAndAttachments(payload: any): {
  body: string;
  attachments: string[];
} {
  if (!payload) return { body: '', attachments: [] };
  const attachments: string[] = [];
  let textPlain = '';
  let textHtml = '';

  const walk = (part: any) => {
    if (!part) return;
    if (part.filename && typeof part.filename === 'string' && part.filename.trim()) {
      attachments.push(part.filename.trim());
    }
    const mime = String(part.mimeType || '').toLowerCase();
    if (part.body?.data && mime === 'text/plain' && !textPlain) {
      textPlain = decodeBase64Url(part.body.data);
    } else if (part.body?.data && mime === 'text/html' && !textHtml) {
      textHtml = decodeBase64Url(part.body.data);
    }
    if (Array.isArray(part.parts)) {
      for (const child of part.parts) walk(child);
    }
  };

  walk(payload);
  return {
    body: textPlain || textHtml || '',
    attachments,
  };
}

export async function fetchGmailIncrementalChanges(params: {
  accessToken: string;
  cursor: string | null;
}): Promise<IncrementalSyncOutput> {
  const headers = { Authorization: `Bearer ${params.accessToken}` };
  const addedIds = new Set<string>();
  const deletedIds = new Set<string>();
  let nextCursor = params.cursor;

  if (params.cursor) {
    const histUrl = `https://gmail.googleapis.com/gmail/v1/users/me/history?startHistoryId=${encodeURIComponent(
      params.cursor,
    )}&historyTypes=messageAdded&historyTypes=messageDeleted&maxResults=50`;
    const histResp = await fetch(histUrl, { headers, signal: AbortSignal.timeout(12000) });

    if (histResp.status === 404) {
      // History ID expired on Google side; fall back once to bounded recent page (never infinite scan)
      nextCursor = null;
    } else if (!histResp.ok) {
      throw new BadGatewayException(`Gmail history sync failed (${histResp.status})`);
    } else {
      const histData = (await histResp.json()) as {
        history?: Array<{
          messagesAdded?: Array<{ message?: { id: string } }>;
          messagesDeleted?: Array<{ message?: { id: string } }>;
        }>;
        historyId?: string;
      };
      for (const record of histData.history ?? []) {
        for (const m of record.messagesAdded ?? []) {
          if (m.message?.id) addedIds.add(m.message.id);
        }
        for (const d of record.messagesDeleted ?? []) {
          if (d.message?.id) deletedIds.add(d.message.id);
        }
      }
      if (histData.historyId) nextCursor = histData.historyId;
    }
  }

  if (!nextCursor) {
    const [profileResp, listResp] = await Promise.all([
      fetch('https://gmail.googleapis.com/gmail/v1/users/me/profile', {
        headers,
        signal: AbortSignal.timeout(10000),
      }),
      fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages?maxResults=20', {
        headers,
        signal: AbortSignal.timeout(10000),
      }),
    ]);

    if (!profileResp.ok || !listResp.ok) {
      throw new BadGatewayException('Failed to fetch initial Gmail message window');
    }
    const profile = (await profileResp.json()) as { historyId?: string };
    const listData = (await listResp.json()) as { messages?: Array<{ id: string }> };
    for (const m of listData.messages ?? []) {
      addedIds.add(m.id);
    }
    nextCursor = profile.historyId ?? null;
  }

  const addedMessages: RawProviderEmail[] = [];
  for (const id of addedIds) {
    if (deletedIds.has(id)) continue;
    const msgResp = await fetch(
      `https://gmail.googleapis.com/gmail/v1/users/me/messages/${encodeURIComponent(id)}?format=full`,
      { headers, signal: AbortSignal.timeout(10000) },
    );
    if (!msgResp.ok) continue;
    const msg = (await msgResp.json()) as any;
    const msgHeaders: Array<{ name: string; value: string }> = msg.payload?.headers ?? [];
    const subject =
      msgHeaders.find((h) => h.name.toLowerCase() === 'subject')?.value || '(No Subject)';
    const fromRaw = msgHeaders.find((h) => h.name.toLowerCase() === 'from')?.value || '';
    const sender = parseFromHeader(fromRaw);
    const { body, attachments } = extractGmailBodyAndAttachments(msg.payload);
    const receivedAt = msg.internalDate ? new Date(Number(msg.internalDate)) : new Date();

    addedMessages.push({
      providerMessageId: msg.id,
      threadId: msg.threadId,
      subject,
      senderName: sender.name,
      senderEmail: sender.email,
      receivedAt,
      snippet: msg.snippet,
      rawBody: body || msg.snippet || '',
      hasAttachments: attachments.length > 0,
      attachmentNames: attachments,
    });
  }

  return {
    addedMessages,
    deletedMessageIds: Array.from(deletedIds),
    nextCursor,
  };
}

export async function fetchOutlookIncrementalChanges(params: {
  accessToken: string;
  cursor: string | null;
}): Promise<IncrementalSyncOutput> {
  const headers = { Authorization: `Bearer ${params.accessToken}` };
  const initialUrl =
    'https://graph.microsoft.com/v1.0/me/mailFolders/inbox/messages/delta?$top=20&$select=id,conversationId,subject,from,receivedDateTime,bodyPreview,body,hasAttachments';
  const targetUrl = params.cursor || initialUrl;

  const resp = await fetch(targetUrl, { headers, signal: AbortSignal.timeout(12000) });
  if (!resp.ok) {
    throw new BadGatewayException(`Outlook delta sync failed (${resp.status})`);
  }

  const data = (await resp.json()) as {
    value?: Array<any>;
    '@odata.deltaLink'?: string;
    '@odata.nextLink'?: string;
  };

  const addedMessages: RawProviderEmail[] = [];
  const deletedIds: string[] = [];

  for (const item of data.value ?? []) {
    if (item['@removed']) {
      if (item.id) deletedIds.push(item.id);
      continue;
    }
    const senderEmail =
      item.from?.emailAddress?.address?.toLowerCase() || 'unknown@outlook.local';
    const senderName = item.from?.emailAddress?.name || undefined;
    addedMessages.push({
      providerMessageId: item.id,
      threadId: item.conversationId,
      subject: item.subject || '(No Subject)',
      senderName,
      senderEmail,
      receivedAt: item.receivedDateTime ? new Date(item.receivedDateTime) : new Date(),
      snippet: item.bodyPreview,
      rawBody: item.body?.content || item.bodyPreview || '',
      hasAttachments: Boolean(item.hasAttachments),
      attachmentNames: [],
    });
  }

  return {
    addedMessages,
    deletedMessageIds: deletedIds,
    nextCursor: data['@odata.deltaLink'] ?? data['@odata.nextLink'] ?? params.cursor,
  };
}
