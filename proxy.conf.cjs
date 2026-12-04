const apiTarget = process.env.API_URL ? process.env.API_URL.replace(/\/+$/, '') : '';

// In-memory mock store used when no external API_URL backend is configured in AI Studio.
const state = (() => {
  let seq = 100;
  const nextId = () => ++seq;
  const now = () => new Date().toISOString();

  const users = new Map([
    ['demo@veylora.app', { id: 1, name: 'Demo User', email: 'demo@veylora.app', password: 'password123', role: 'USER' }],
  ]);

  let mailSettings = {
    custom: false,
    email: null,
    host: 'smtp.gmail.com',
    port: 587,
    defaultAvailable: true,
  };

  let exotelSettings = {
    custom: false,
    defaultAvailable: true,
    accountSid: null,
    apiKey: null,
    subdomain: 'api.in.exotel.com',
    callerId: null,
    smsFrom: null,
    dltEntityId: null,
    defaultAppId: null,
  };

  let devices = [
    {
      id: 1,
      deviceUid: 'dev-pixel-7a',
      name: 'Office Android 1',
      model: 'Pixel 7a',
      manufacturer: 'Google',
      platform: 'ANDROID',
      status: 'ONLINE',
      lastSeenAt: now(),
      createdAt: now(),
    },
  ];

  let templates = [
    {
      id: 1,
      name: 'Appointment Reminder',
      channel: 'SMS',
      subject: null,
      body: 'Hi {{name}}, this is a reminder for your appointment tomorrow.',
      createdAt: now(),
    },
    {
      id: 2,
      name: 'Welcome Email',
      channel: 'EMAIL',
      subject: 'Welcome to Veylora, {{name}}',
      body: 'Hello {{name}},\n\nThank you for joining us.',
      createdAt: now(),
    },
  ];

  let audios = [
    {
      id: 1,
      title: 'Greeting Prompt',
      filename: 'tts-greeting.txt',
      durationSeconds: 8,
      fileSizeBytes: 0,
      language: 'en-IN',
      type: 'TTS_GENERATED',
      ttsScript: 'Hello {{name}}, thank you for answering our call.',
      voiceName: 'Phone voice',
      active: true,
      createdAt: now(),
      audioUrl: '',
    },
  ];

  let campaigns = [
    {
      id: 1,
      name: 'April Follow-up SMS',
      description: null,
      type: 'SMS',
      status: 'COMPLETED',
      scheduledAt: null,
      startedAt: now(),
      completedAt: now(),
      totalRecipients: 2,
      successfulCount: 2,
      failedCount: 0,
      rateLimitPerMinute: 10,
      maxRetries: 1,
      retryDelayMinutes: 1,
      retryOnNoAnswer: false,
      selectedDeviceId: '1',
      selectedSimSlot: 1,
      messageBody: 'Hi {{name}}, checking in on your request.',
      emailSubject: null,
      createdAt: now(),
      provider: 'PHONE',
      exotelAppId: null,
      dltTemplateId: null,
    },
  ];

  const recipientsByCampaign = new Map([
    [
      1,
      [
        { id: 1, name: 'Aarav', phoneNumber: '+919876543210', email: null, status: 'DONE', attempts: 1, lastError: null },
        { id: 2, name: 'Meera', phoneNumber: '+919876543211', email: null, status: 'DONE', attempts: 1, lastError: null },
      ],
    ],
  ]);
  const attachmentsByCampaign = new Map();
  const personalByCampaign = new Map();
  const docMapByCampaign = new Map();

  let smsLogs = [
    { id: 1, recipientPhone: '+919876543210', messageBody: 'Hi Aarav, checking in on your request.', status: 'DELIVERED', errorMessage: null, createdAt: now(), sentAt: now() },
    { id: 2, recipientPhone: '+919876543211', messageBody: 'Hi Meera, checking in on your request.', status: 'SENT', errorMessage: null, createdAt: now(), sentAt: now() },
  ];
  let callLogs = [
    { id: 1, phoneNumber: '+919876543210', callType: 'OUTBOUND', status: 'COMPLETED', durationSeconds: 24, createdAt: now() },
  ];
  let emailLogs = [
    { id: 1, recipientEmail: 'aarav@example.com', subject: 'Welcome to Veylora', status: 'SENT', errorMessage: null, createdAt: now(), sentAt: now() },
  ];

  return {
    nextId,
    now,
    users,
    getMailSettings: () => mailSettings,
    setMailSettings: (v) => { mailSettings = v; },
    getExotelSettings: () => exotelSettings,
    setExotelSettings: (v) => { exotelSettings = v; },
    devices,
    templates,
    audios,
    campaigns,
    recipientsByCampaign,
    attachmentsByCampaign,
    personalByCampaign,
    docMapByCampaign,
    smsLogs,
    callLogs,
    emailLogs,
  };
})();

function parseCookies(req) {
  const header = req.headers.cookie || '';
  const out = {};
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx > 0) out[part.slice(0, idx).trim()] = decodeURIComponent(part.slice(idx + 1).trim());
  }
  return out;
}

function readRawBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

async function readJson(req) {
  const buf = await readRawBody(req);
  if (!buf.length) return {};
  try {
    return JSON.parse(buf.toString('utf8'));
  } catch {
    return {};
  }
}

function parseMultipartMeta(req, buf) {
  const ct = req.headers['content-type'] || '';
  const m = ct.match(/boundary=(?:"([^"]+)"|([^;\s]+))/i);
  if (!m) return { fields: {}, files: [] };
  const boundary = m[1] || m[2];
  const raw = buf.toString('latin1');
  const parts = raw.split('--' + boundary).slice(1, -1);
  const fields = {};
  const files = [];
  for (const part of parts) {
    const sep = part.indexOf('\r\n\r\n');
    if (sep < 0) continue;
    const hdr = part.slice(0, sep);
    let body = part.slice(sep + 4);
    if (body.endsWith('\r\n')) body = body.slice(0, -2);
    const nameMatch = hdr.match(/name="([^"]+)"/);
    const fileMatch = hdr.match(/filename="([^"]*)"/);
    const typeMatch = hdr.match(/Content-Type:\s*([^\r\n]+)/i);
    if (fileMatch && fileMatch[1]) {
      files.push({
        field: nameMatch ? nameMatch[1] : 'file',
        fileName: fileMatch[1],
        contentType: typeMatch ? typeMatch[1].trim() : 'application/octet-stream',
        sizeBytes: Buffer.byteLength(body, 'latin1'),
      });
    } else if (nameMatch) {
      fields[nameMatch[1]] = Buffer.from(body, 'latin1').toString('utf8');
    }
  }
  return { fields, files };
}

function sendJson(res, status, data, extraHeaders = {}) {
  res.writeHead(status, { 'Content-Type': 'application/json', ...extraHeaders });
  res.end(data === undefined ? '' : JSON.stringify(data));
}

function sendEmpty(res, status, extraHeaders = {}) {
  res.writeHead(status, extraHeaders);
  res.end();
}

async function handleMockApi(req, res) {
  const url = (req.url || '').split('?')[0];
  const method = (req.method || 'GET').toUpperCase();

  if (url === '/api/v1/auth/csrf' && method === 'GET') {
    const token = 'mock-xsrf-token';
    return sendJson(res, 200, { token }, {
      'Set-Cookie': `XSRF-TOKEN=${token}; Path=/; SameSite=Lax`,
    });
  }

  if (url === '/api/v1/auth/register' && method === 'POST') {
    const body = await readJson(req);
    const email = String(body.email || '').trim().toLowerCase();
    const name = String(body.name || '').trim();
    const password = String(body.password || '');
    if (!name || !email || password.length < 8) {
      return sendJson(res, 400, { message: 'Name, valid email, and password (min 8 chars) are required.' });
    }
    if (state.users.has(email)) {
      return sendJson(res, 409, { message: 'An account with this email already exists.' });
    }
    const user = { id: state.nextId(), name, email, password, role: 'USER' };
    state.users.set(email, user);
    return sendJson(res, 201, { id: user.id, name: user.name, email: user.email, role: user.role });
  }

  if (url === '/api/v1/auth/login' && method === 'POST') {
    const body = await readJson(req);
    const email = String(body.email || '').trim().toLowerCase();
    const password = String(body.password || '');
    let user = state.users.get(email);
    if (!user) {
      // Allow immediate sign-in for first-time preview users if email looks valid
      if (!email.includes('@') || !password) {
        return sendJson(res, 401, { message: 'Invalid email or password.' });
      }
      user = {
        id: state.nextId(),
        name: email.split('@')[0],
        email,
        password,
        role: 'USER',
      };
      state.users.set(email, user);
    } else if (user.password !== password) {
      return sendJson(res, 401, { message: 'Invalid email or password.' });
    }
    return sendJson(
      res,
      200,
      { id: user.id, name: user.name, email: user.email, role: user.role },
      { 'Set-Cookie': `VEYLORA_SESSION=${encodeURIComponent(user.email)}; Path=/; HttpOnly; SameSite=Lax` }
    );
  }

  if (url === '/api/v1/auth/logout' && method === 'POST') {
    return sendEmpty(res, 204, {
      'Set-Cookie': 'VEYLORA_SESSION=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax',
    });
  }

  const cookies = parseCookies(req);
  if (!cookies.VEYLORA_SESSION) {
    return sendJson(res, 401, { message: 'Authentication required.' });
  }

  // Dashboard
  if (url === '/api/v1/dashboard/summary' && method === 'GET') {
    const onlineDevices = state.devices.filter((d) => d.status === 'ONLINE').length;
    const activeCampaigns = state.campaigns.filter((c) => c.status === 'RUNNING').length;
    return sendJson(res, 200, {
      totalContacts: state.campaigns.reduce((a, c) => a + c.totalRecipients, 0),
      callsToday: state.callLogs.length,
      answeredCalls: state.callLogs.filter((c) => c.status === 'COMPLETED').length,
      missedCalls: state.callLogs.filter((c) => c.status === 'MISSED').length,
      failedCalls: state.callLogs.filter((c) => c.status === 'FAILED').length,
      smsSubmitted: state.smsLogs.length,
      smsDelivered: state.smsLogs.filter((s) => s.status === 'DELIVERED' || s.status === 'SENT').length,
      smsFailed: state.smsLogs.filter((s) => s.status === 'FAILED').length,
      emailsAccepted: state.emailLogs.length,
      emailsBounced: 0,
      emailsFailed: state.emailLogs.filter((e) => e.status === 'FAILED').length,
      activeCampaigns,
      onlineDevices,
      totalDevices: state.devices.length,
      generatedAt: state.now(),
      recentActivity: [
        { timestamp: state.now(), type: 'CAMPAIGN', title: 'April Follow-up SMS', detail: '2 recipients completed' },
      ],
    });
  }

  // Devices
  if (url === '/api/v1/devices' && method === 'GET') {
    state.devices.forEach((d) => {
      if (d.status === 'ONLINE') d.lastSeenAt = state.now();
    });
    return sendJson(res, 200, state.devices);
  }
  if (url === '/api/v1/devices/pairing-codes' && method === 'POST') {
    const code = String(Math.floor(100000 + Math.random() * 900000));
    const expiresAt = new Date(Date.now() + 10 * 60_000).toISOString();
    return sendJson(res, 200, { code, expiresAt });
  }
  const disableDevMatch = url.match(/^\/api\/v1\/devices\/(\d+)\/disable$/);
  if (disableDevMatch && method === 'PATCH') {
    const id = Number(disableDevMatch[1]);
    const dev = state.devices.find((d) => d.id === id);
    if (!dev) return sendJson(res, 404, { message: 'Device not found.' });
    dev.status = 'DISABLED';
    return sendJson(res, 200, dev);
  }
  const devMatch = url.match(/^\/api\/v1\/devices\/(\d+)$/);
  if (devMatch && method === 'DELETE') {
    const id = Number(devMatch[1]);
    const idx = state.devices.findIndex((d) => d.id === id);
    if (idx >= 0) state.devices.splice(idx, 1);
    return sendEmpty(res, 204);
  }

  // Mail Settings
  if (url === '/api/v1/mail-settings' && method === 'GET') {
    return sendJson(res, 200, state.getMailSettings());
  }
  if (url === '/api/v1/mail-settings' && method === 'PUT') {
    const body = await readJson(req);
    const updated = {
      custom: true,
      email: body.email || null,
      host: body.host || 'smtp.gmail.com',
      port: body.port || 587,
      defaultAvailable: true,
    };
    state.setMailSettings(updated);
    return sendJson(res, 200, updated);
  }
  if (url === '/api/v1/mail-settings' && method === 'DELETE') {
    const reset = { custom: false, email: null, host: 'smtp.gmail.com', port: 587, defaultAvailable: true };
    state.setMailSettings(reset);
    return sendJson(res, 200, reset);
  }
  if (url === '/api/v1/mail-settings/test' && method === 'POST') {
    return sendJson(res, 200, { status: 'SENT' });
  }

  // Exotel Settings
  if (url === '/api/v1/exotel-settings' && method === 'GET') {
    return sendJson(res, 200, state.getExotelSettings());
  }
  if (url === '/api/v1/exotel-settings' && method === 'PUT') {
    const body = await readJson(req);
    const updated = {
      custom: true,
      defaultAvailable: true,
      accountSid: body.accountSid || null,
      apiKey: body.apiKey || null,
      subdomain: body.subdomain || 'api.in.exotel.com',
      callerId: body.callerId || null,
      smsFrom: body.smsFrom || null,
      dltEntityId: body.dltEntityId || null,
      defaultAppId: body.defaultAppId || null,
    };
    state.setExotelSettings(updated);
    return sendJson(res, 200, updated);
  }
  if (url === '/api/v1/exotel-settings' && method === 'DELETE') {
    const reset = {
      custom: false, defaultAvailable: true, accountSid: null, apiKey: null,
      subdomain: 'api.in.exotel.com', callerId: null, smsFrom: null, dltEntityId: null, defaultAppId: null,
    };
    state.setExotelSettings(reset);
    return sendJson(res, 200, reset);
  }
  if ((url === '/api/v1/exotel-settings/test-sms' || url === '/api/v1/exotel-settings/test-call') && method === 'POST') {
    return sendJson(res, 200, { status: 'QUEUED' });
  }

  // Templates
  if (url === '/api/v1/templates' && method === 'GET') {
    return sendJson(res, 200, state.templates);
  }
  if (url === '/api/v1/templates' && method === 'POST') {
    const body = await readJson(req);
    const item = {
      id: state.nextId(),
      name: body.name || 'Untitled',
      channel: body.channel || 'SMS',
      subject: body.subject || null,
      body: body.body || '',
      createdAt: state.now(),
    };
    state.templates.unshift(item);
    return sendJson(res, 201, item);
  }
  const tplMatch = url.match(/^\/api\/v1\/templates\/(\d+)$/);
  if (tplMatch && method === 'DELETE') {
    const id = Number(tplMatch[1]);
    const idx = state.templates.findIndex((t) => t.id === id);
    if (idx >= 0) state.templates.splice(idx, 1);
    return sendEmpty(res, 204);
  }

  // Audio
  if (url === '/api/v1/audio' && method === 'GET') {
    return sendJson(res, 200, state.audios);
  }
  if (url === '/api/v1/audio' && method === 'POST') {
    const raw = await readRawBody(req);
    const { fields, files } = parseMultipartMeta(req, raw);
    const f = files[0] || { fileName: 'recording.mp3', sizeBytes: 10240 };
    const item = {
      id: state.nextId(),
      title: fields.title || f.fileName,
      filename: f.fileName,
      durationSeconds: 15,
      fileSizeBytes: f.sizeBytes,
      language: fields.language || 'hi-IN',
      type: 'UPLOADED_AUDIO',
      ttsScript: null,
      voiceName: null,
      active: true,
      createdAt: state.now(),
      audioUrl: '',
    };
    state.audios.unshift(item);
    return sendJson(res, 201, item);
  }
  if (url === '/api/v1/audio/tts' && method === 'POST') {
    const body = await readJson(req);
    const item = {
      id: state.nextId(),
      title: body.title || 'Spoken Text',
      filename: 'tts.txt',
      durationSeconds: 10,
      fileSizeBytes: 0,
      language: body.language || 'hi-IN',
      type: 'TTS_GENERATED',
      ttsScript: body.ttsScript || '',
      voiceName: body.voiceName || 'Phone voice',
      active: true,
      createdAt: state.now(),
      audioUrl: '',
    };
    state.audios.unshift(item);
    return sendJson(res, 201, item);
  }
  const audioMatch = url.match(/^\/api\/v1\/audio\/(\d+)$/);
  if (audioMatch && method === 'DELETE') {
    const id = Number(audioMatch[1]);
    const idx = state.audios.findIndex((a) => a.id === id);
    if (idx >= 0) state.audios.splice(idx, 1);
    return sendEmpty(res, 204);
  }

  // Campaigns
  if (url === '/api/v1/campaigns' && method === 'GET') {
    return sendJson(res, 200, state.campaigns);
  }
  if (url === '/api/v1/campaigns' && method === 'POST') {
    const body = await readJson(req);
    const c = {
      id: state.nextId(),
      name: body.name || 'New Campaign',
      description: null,
      type: body.type || 'SMS',
      status: 'DRAFT',
      scheduledAt: null,
      startedAt: null,
      completedAt: null,
      totalRecipients: 0,
      successfulCount: 0,
      failedCount: 0,
      rateLimitPerMinute: body.rateLimitPerMinute ?? 5,
      maxRetries: body.maxRetries ?? 1,
      retryDelayMinutes: body.retryDelayMinutes ?? 1,
      retryOnNoAnswer: !!body.retryOnNoAnswer,
      selectedDeviceId: body.selectedDeviceId ?? null,
      selectedSimSlot: body.selectedSimSlot ?? null,
      messageBody: body.messageBody ?? null,
      emailSubject: body.emailSubject ?? null,
      createdAt: state.now(),
      provider: body.provider || 'PHONE',
      exotelAppId: body.exotelAppId ?? null,
      dltTemplateId: body.dltTemplateId ?? null,
    };
    state.campaigns.unshift(c);
    state.recipientsByCampaign.set(c.id, []);
    return sendJson(res, 201, c);
  }

  const campMatch = url.match(/^\/api\/v1\/campaigns\/(\d+)(?:\/(.*))?$/);
  if (campMatch) {
    const id = Number(campMatch[1]);
    const sub = campMatch[2] || '';
    const c = state.campaigns.find((x) => x.id === id);
    if (!c) return sendJson(res, 404, { message: 'Campaign not found.' });

    if (!sub && method === 'GET') return sendJson(res, 200, c);
    if (!sub && method === 'DELETE') {
      state.campaigns.splice(state.campaigns.indexOf(c), 1);
      return sendEmpty(res, 204);
    }

    if (sub === 'recipients' && method === 'GET') {
      return sendJson(res, 200, state.recipientsByCampaign.get(id) || []);
    }
    if (sub === 'recipients' && method === 'POST') {
      const body = await readJson(req);
      const list = state.recipientsByCampaign.get(id) || [];
      const incoming = Array.isArray(body.recipients) ? body.recipients : [];
      let added = 0;
      for (const r of incoming) {
        list.push({
          id: state.nextId(),
          name: r.name || null,
          phoneNumber: r.phoneNumber || '',
          email: r.email || null,
          status: 'PENDING',
          attempts: 0,
          lastError: null,
        });
        added++;
      }
      state.recipientsByCampaign.set(id, list);
      c.totalRecipients = list.length;
      return sendJson(res, 200, { added, duplicates: 0, invalid: 0, total: list.length });
    }

    if (['start', 'pause', 'resume', 'cancel', 'retry-failed'].includes(sub) && method === 'POST') {
      const recs = state.recipientsByCampaign.get(id) || [];
      if (sub === 'start' || sub === 'resume') {
        c.status = 'COMPLETED';
        c.startedAt = c.startedAt || state.now();
        c.completedAt = state.now();
        recs.forEach((r) => {
          r.status = 'DONE';
          r.attempts = Math.max(1, r.attempts);
        });
        c.successfulCount = recs.length;
        c.failedCount = 0;
      } else if (sub === 'pause') {
        c.status = 'PAUSED';
      } else if (sub === 'cancel') {
        c.status = 'FAILED';
        recs.forEach((r) => {
          if (r.status === 'PENDING') r.status = 'CANCELLED';
        });
      } else if (sub === 'retry-failed') {
        c.status = 'RUNNING';
      }
      return sendJson(res, 200, c);
    }

    if (sub === 'attachments' && method === 'GET') {
      return sendJson(res, 200, state.attachmentsByCampaign.get(id) || []);
    }
    if (sub === 'attachments' && method === 'POST') {
      const raw = await readRawBody(req);
      const { files } = parseMultipartMeta(req, raw);
      const f = files[0] || { fileName: 'attachment.pdf', contentType: 'application/pdf', sizeBytes: 1024 };
      const att = { id: state.nextId(), fileName: f.fileName, contentType: f.contentType, sizeBytes: f.sizeBytes };
      const list = state.attachmentsByCampaign.get(id) || [];
      list.push(att);
      state.attachmentsByCampaign.set(id, list);
      return sendJson(res, 201, att);
    }
    const attDelMatch = sub.match(/^attachments\/(\d+)$/);
    if (attDelMatch && method === 'DELETE') {
      const attId = Number(attDelMatch[1]);
      const list = (state.attachmentsByCampaign.get(id) || []).filter((a) => a.id !== attId);
      state.attachmentsByCampaign.set(id, list);
      return sendEmpty(res, 204);
    }

    if (sub === 'personal-files' && method === 'GET') {
      return sendJson(res, 200, state.personalByCampaign.get(id) || []);
    }
    if (sub === 'personal-files' && method === 'POST') {
      const raw = await readRawBody(req);
      const { files } = parseMultipartMeta(req, raw);
      const list = state.personalByCampaign.get(id) || [];
      let added = 0;
      for (const f of files) {
        list.push({ id: state.nextId(), fileName: f.fileName, sizeBytes: f.sizeBytes });
        added++;
      }
      state.personalByCampaign.set(id, list);
      return sendJson(res, 200, { added, replaced: 0, skipped: [] });
    }
    if (sub === 'personal-files' && method === 'DELETE') {
      state.personalByCampaign.set(id, []);
      return sendEmpty(res, 204);
    }
    if (sub === 'personal-files/mapping' && method === 'PUT') {
      const body = await readJson(req);
      const pairs = Array.isArray(body.pairs) ? body.pairs : [];
      state.docMapByCampaign.set(id, pairs);
      return sendJson(res, 200, { saved: pairs.length, skipped: 0 });
    }
    if (sub === 'personal-files/check' && method === 'GET') {
      const recs = state.recipientsByCampaign.get(id) || [];
      const files = state.personalByCampaign.get(id) || [];
      return sendJson(res, 200, {
        files: files.length,
        recipients: recs.length,
        matched: Math.min(files.length, recs.length),
        missingCount: Math.max(0, recs.length - files.length),
        missingSample: [],
        unusedFiles: [],
      });
    }
  }

  // Logs
  if (url === '/api/v1/sms' && method === 'GET') return sendJson(res, 200, state.smsLogs);
  if (url === '/api/v1/call-logs' && method === 'GET') return sendJson(res, 200, state.callLogs);
  if (url === '/api/v1/emails' && method === 'GET') return sendJson(res, 200, state.emailLogs);

  return sendJson(res, 404, { message: `Endpoint not found: ${method} ${url}` });
}

const http = require('node:http');
const https = require('node:https');

function probeUrl(baseUrl, timeoutMs = 2000) {
  return new Promise((resolve) => {
    try {
      const u = new URL('/api/v1/auth/csrf', baseUrl);
      const lib = u.protocol === 'https:' ? https : http;
      const req = lib.request(
        {
          hostname: u.hostname,
          port: u.port || (u.protocol === 'https:' ? 443 : 80),
          path: u.pathname,
          method: 'GET',
          timeout: timeoutMs,
          rejectUnauthorized: false,
        },
        (res) => {
          res.resume();
          resolve(res.statusCode >= 200 && res.statusCode < 500);
        }
      );
      req.on('error', () => resolve(false));
      req.on('timeout', () => {
        req.destroy();
        resolve(false);
      });
      req.end();
    } catch {
      resolve(false);
    }
  });
}

let cachedTarget = null;
let cachedAt = 0;

async function resolveBackendTarget() {
  if (!apiTarget) return null;
  if (Date.now() - cachedAt < 30_000) return cachedTarget;

  if (await probeUrl(apiTarget)) {
    cachedTarget = apiTarget;
    cachedAt = Date.now();
    return cachedTarget;
  }

  try {
    const u = new URL(apiTarget);
    if (!u.port) {
      const fallback2626 = `http://${u.hostname}:2626`;
      if (await probeUrl(fallback2626)) {
        cachedTarget = fallback2626;
        cachedAt = Date.now();
        return cachedTarget;
      }
    }
  } catch { /* ignore invalid URL */ }

  cachedTarget = null;
  cachedAt = Date.now();
  return null;
}

let proxyInstance = null;

module.exports = {
  '/api': {
    target: apiTarget || 'http://localhost:2626',
    secure: false,
    changeOrigin: true,
    configure(proxy) {
      proxyInstance = proxy;
      proxy.on('proxyReq', (proxyReq) => {
        proxyReq.removeHeader('origin');
      });
      proxy.on('proxyRes', (proxyRes, req) => {
        const isHttps = req.headers['x-forwarded-proto'] === 'https';
        const sc = proxyRes.headers['set-cookie'];
        if (isHttps && Array.isArray(sc)) {
          proxyRes.headers['set-cookie'] = sc.map((cookie) => {
            let c = cookie.replace(/;\s*SameSite=[^;]*/gi, '');
            if (!/;\s*Secure\b/i.test(c)) c += '; Secure';
            c += '; SameSite=None';
            return c;
          });
        }
      });
    },
    async bypass(req, res) {
      if (!res) return undefined;
      if (req.url && req.url.startsWith('/api/')) {
        const target = await resolveBackendTarget();
        if (target && proxyInstance) {
          proxyInstance.options.target = target;
          return undefined;
        }
        try {
          await handleMockApi(req, res);
        } catch (err) {
          if (!res.writableEnded) {
            sendJson(res, 500, { message: err?.message || 'Mock API error' });
          }
        }
        return req.url;
      }
      return undefined;
    },
  },
};
