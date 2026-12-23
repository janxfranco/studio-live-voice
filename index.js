const express = require('express');
const http = require('http');
const fs = require('fs');
const path = require('path');
const { Server } = require('socket.io');
const { TikTokLiveConnection } = require('tiktok-live-connector');
const { MsEdgeTTS, OUTPUT_FORMAT } = require('msedge-tts');
const { createClient } = require('@supabase/supabase-js');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.json({ limit: '15mb' }));

// Conexión a Supabase usando las variables de entorno en Render
const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY;
const supabase = (SUPABASE_URL && SUPABASE_ANON_KEY)
    ? createClient(SUPABASE_URL, SUPABASE_ANON_KEY)
    : null;

if (supabase) {
    console.log('✅ Supabase conectado correctamente');
} else {
    console.warn('⚠️ Faltan SUPABASE_URL o SUPABASE_ANON_KEY en las variables de entorno');
}

const SOUNDS_DIR = path.join(__dirname, 'sonidos');
const SOUNDS_DB = path.join(SOUNDS_DIR, 'config.json');
const OVERLAY_DB = path.join(__dirname, 'overlay-config.json');
const GOALS_DB = path.join(__dirname, 'goals-state.json');

if (!fs.existsSync(SOUNDS_DIR)) fs.mkdirSync(SOUNDS_DIR, { recursive: true });
app.use('/sonidos', express.static(SOUNDS_DIR));

function loadJSON(file, fallback) {
    try {
        if (fs.existsSync(file)) return JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch (e) {}
    return fallback;
}

function saveJSON(file, data) {
    try {
        fs.writeFileSync(file, JSON.stringify(data, null, 2), 'utf8');
    } catch (e) {
        console.error('Error guardando', file, e.message);
    }
}

let soundsConfig = loadJSON(SOUNDS_DB, { follow: [], share: [], gift: [] });
let overlayConfig = loadJSON(OVERLAY_DB, {
    width: 1080,
    height: 1920,
    bgOpacity: 0.85,
    infoText: '🎮 Juego: Por definir\n🔑 Sala: - | Clave: -',
    items: {
        meta:     { show: true, x: 5,  y: 4,  scale: 1, width: 380, height: 0 },
        giftGoal: { show: true, x: 5,  y: 11, scale: 1, width: 380, height: 0 },
        taps:     { show: true, x: 5,  y: 20, scale: 1, width: 220, height: 0 },
        donors:   { show: true, x: 55, y: 20, scale: 1, width: 220, height: 0 },
        info:     { show: true, x: 5,  y: 38, scale: 1, width: 320, height: 0 },
        alertas:  { show: true, x: 10, y: 52, scale: 1, width: 340, height: 0 },
        lastGift: { show: true, x: 5,  y: 68, scale: 1, width: 260, height: 0 }
    }
});

let goalsState = loadJSON(GOALS_DB, {
    likeGoal: 1000,
    keepLikes: false,
    totalLikes: 0,
    giftGoal: 5000,
    giftGoalTitle: '🎁 Meta de Regalos',
    keepCoins: true,
    totalCoins: 0
});

let connection = null;
let totalLikes = Number(goalsState.totalLikes) || 0;
let totalCoins = Number(goalsState.totalCoins) || 0;
let likeGoal = Number(goalsState.likeGoal) || 1000;
let giftGoal = Number(goalsState.giftGoal) || 5000;
let giftGoalTitle = goalsState.giftGoalTitle || '🎁 Meta de Regalos';
let keepLikes = Boolean(goalsState.keepLikes);
let keepCoins = Boolean(goalsState.keepCoins !== false);

let viewerCount = 0;
let peakViewers = 0;
let likesByUser = {};
let coinsByUser = {};
let firstTappers = new Set();
let lastGiftData = null;
let globalVolume = 1.0;
let likeLogsCount = 0;

function persistGoals() {
    goalsState = {
        likeGoal,
        keepLikes,
        totalLikes: keepLikes ? totalLikes : 0,
        giftGoal,
        giftGoalTitle,
        keepCoins,
        totalCoins: keepCoins ? totalCoins : 0
    };
    saveJSON(GOALS_DB, goalsState);
}

function getTop3(obj) {
    return Object.entries(obj)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 3)
        .map(([user, total]) => ({ user, total }));
}

function emitStats() {
    io.emit('stats', {
        totalLikes,
        totalCoins,
        likeGoal,
        giftGoal,
        giftGoalTitle,
        keepLikes,
        keepCoins,
        viewerCount,
        peakViewers,
        topTappers: getTop3(likesByUser),
        topDonors: getTop3(coinsByUser),
        lastGift: lastGiftData
    });
}

function resetLiveCounters(forceAll = false) {
    if (forceAll || !keepLikes) {
        totalLikes = 0;
        likesByUser = {};
        firstTappers = new Set();
    }
    if (forceAll || !keepCoins) {
        totalCoins = 0;
        coinsByUser = {};
        lastGiftData = null;
    }
    viewerCount = 0;
    peakViewers = 0;
    likeLogsCount = 0;
    persistGoals();
    emitStats();
}

// Helper para verificar el token JWT del usuario
async function getAuthUser(req) {
    if (!supabase) return null;
    const authHeader = req.headers.authorization || '';
    const token = authHeader.replace(/^Bearer\s+/i, '').trim();
    if (!token) return null;
    try {
        const { data, error } = await supabase.auth.getUser(token);
        if (error || !data?.user) return null;
        return data.user;
    } catch (e) {
        return null;
    }
}

function genAdminCode() {
    const num = Math.floor(1000 + Math.random() * 9000);
    return `ADMIN-${num}`;
}

app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, 'index.html'));
});

// ==================== API AUTENTICACIÓN (SUPABASE) ====================
app.post('/api/auth/register', async (req, res) => {
    if (!supabase) return res.status(500).json({ error: 'Supabase no está configurado en el servidor.' });
    const { email, password, full_name } = req.body || {};
    if (!email || !password) return res.status(400).json({ error: 'Correo y contraseña requeridos.' });

    try {
        const { data, error } = await supabase.auth.signUp({
            email: email.trim(),
            password,
            options: { data: { full_name: (full_name || '').trim() } }
        });
        if (error) return res.status(400).json({ error: error.message });

        res.json({
            ok: true,
            user: data.user,
            session: data.session,
            needsEmailConfirmation: !data.session
        });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/auth/login', async (req, res) => {
    if (!supabase) return res.status(500).json({ error: 'Supabase no está configurado en el servidor.' });
    const { email, password } = req.body || {};
    if (!email || !password) return res.status(400).json({ error: 'Correo y contraseña requeridos.' });

    try {
        const { data, error } = await supabase.auth.signInWithPassword({
            email: email.trim(),
            password
        });
        if (error) return res.status(401).json({ error: error.message });

        res.json({ ok: true, user: data.user, session: data.session });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.get('/api/auth/me', async (req, res) => {
    const user = await getAuthUser(req);
    if (!user) return res.status(401).json({ error: 'Sesión inválida o expirada' });
    res.json({ ok: true, user });
});

// ==================== API CONFIGURACIÓN EN LA NUBE (bot_configs) ====================
app.get('/api/config', async (req, res) => {
    const user = await getAuthUser(req);
    if (!user) return res.status(401).json({ error: 'No autenticado' });

    try {
        const { data, error } = await supabase
            .from('bot_configs')
            .select('settings, overlay_config, global_volume, updated_at')
            .eq('owner_id', user.id)
            .maybeSingle();

        if (error) return res.status(500).json({ error: error.message });

        if (data?.overlay_config && data.overlay_config.items) {
            overlayConfig = data.overlay_config;
        }
        if (data?.global_volume !== undefined && data.global_volume !== null) {
            globalVolume = Number(data.global_volume);
        }

        res.json({
            ok: true,
            settings: data?.settings || {},
            overlay_config: data?.overlay_config || overlayConfig,
            global_volume: globalVolume
        });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/config', async (req, res) => {
    const user = await getAuthUser(req);
    if (!user) return res.status(401).json({ error: 'No autenticado' });

    const { settings, overlay_config, global_volume } = req.body || {};
    const payload = {
        owner_id: user.id,
        updated_at: new Date().toISOString()
    };
    if (settings !== undefined) payload.settings = settings;
    if (overlay_config !== undefined) {
        payload.overlay_config = overlay_config;
        overlayConfig = overlay_config;
        saveJSON(OVERLAY_DB, overlayConfig);
        io.emit('overlayConfig', overlayConfig);
    }
    if (global_volume !== undefined) {
        const v = Math.max(0, Math.min(2, Number(global_volume)));
        payload.global_volume = v;
        globalVolume = v;
        io.emit('globalVolume', globalVolume);
    }

    try {
        const { error } = await supabase
            .from('bot_configs')
            .upsert(payload, { onConflict: 'owner_id' });
        if (error) return res.status(500).json({ error: error.message });
        res.json({ ok: true, global_volume: globalVolume });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/volume/global', async (req, res) => {
    const user = await getAuthUser(req);
    if (!user) return res.status(401).json({ error: 'No autenticado' });

    const v = Math.max(0, Math.min(2, Number(req.body?.volume ?? 1)));
    globalVolume = v;
    io.emit('globalVolume', globalVolume);

    try {
        await supabase
            .from('bot_configs')
            .upsert({ owner_id: user.id, global_volume: v, updated_at: new Date().toISOString() }, { onConflict: 'owner_id' });
    } catch (e) {}

    res.json({ ok: true, global_volume: globalVolume });
});

// ==================== API SISTEMA DE ADMIN (bot_admins) ====================
app.get('/api/admins', async (req, res) => {
    const user = await getAuthUser(req);
    if (!user) return res.status(401).json({ error: 'No autenticado' });

    try {
        const { data, error } = await supabase
            .from('bot_admins')
            .select('id, admin_email, admin_code, role, active, created_at')
            .eq('owner_id', user.id)
            .order('created_at', { ascending: false });

        if (error) return res.status(500).json({ error: error.message });
        res.json({ ok: true, admins: data || [] });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/admins/code', async (req, res) => {
    const user = await getAuthUser(req);
    if (!user) return res.status(401).json({ error: 'No autenticado' });

    const code = genAdminCode();
    try {
        const { data, error } = await supabase
            .from('bot_admins')
            .insert({ owner_id: user.id, admin_code: code, role: 'admin', active: true })
            .select()
            .single();
        if (error) return res.status(500).json({ error: error.message });
        res.json({ ok: true, admin: data, code });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/admins/email', async (req, res) => {
    const user = await getAuthUser(req);
    if (!user) return res.status(401).json({ error: 'No autenticado' });

    const email = (req.body?.email || '').trim().toLowerCase();
    if (!email || !email.includes('@')) return res.status(400).json({ error: 'Correo inválido' });

    try {
        const { data, error } = await supabase
            .from('bot_admins')
            .insert({ owner_id: user.id, admin_email: email, role: 'admin', active: true })
            .select()
            .single();
        if (error) return res.status(500).json({ error: error.message });
        res.json({ ok: true, admin: data });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.delete('/api/admins/:id', async (req, res) => {
    const user = await getAuthUser(req);
    if (!user) return res.status(401).json({ error: 'No autenticado' });

    try {
        const { error } = await supabase
            .from('bot_admins')
            .delete()
            .eq('id', req.params.id)
            .eq('owner_id', user.id);
        if (error) return res.status(500).json({ error: error.message });
        res.json({ ok: true });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/admins/redeem', async (req, res) => {
    const user = await getAuthUser(req);
    if (!user) return res.status(401).json({ error: 'No autenticado' });

    const code = (req.body?.code || '').trim().toUpperCase();
    if (!code) return res.status(400).json({ error: 'Ingresa un código válido' });

    try {
        const { data, error } = await supabase
            .from('bot_admins')
            .select('id, owner_id, role, active')
            .eq('admin_code', code)
            .eq('active', true)
            .maybeSingle();

        if (error) return res.status(500).json({ error: error.message });
        if (!data) return res.status(404).json({ error: 'Código no válido o inactivo' });

        res.json({ ok: true, role: 'admin', owner_id: data.owner_id });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// ==================== API SONIDOS PERSONALIZADOS ====================
app.get('/api/sounds', (req, res) => res.json(soundsConfig));

app.post('/api/sounds/upload', (req, res) => {
    const { category, name, filename, dataUrl } = req.body || {};
    if (!['follow', 'share', 'gift'].includes(category) || !dataUrl) {
        return res.status(400).json({ error: 'Datos inválidos' });
    }
    const match = String(dataUrl).match(/^data:audio\/[^;]+;base64,(.+)$/);
    if (!match) return res.status(400).json({ error: 'Formato de audio no válido' });

    const ext = (path.extname(filename || '') || '.mp3').replace(/[^a-zA-Z0-9.]/g, '') || '.mp3';
    const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    const savedFile = `${category}_${id}${ext}`;
    fs.writeFileSync(path.join(SOUNDS_DIR, savedFile), Buffer.from(match[1], 'base64'));

    const item = {
        id,
        name: (name || filename || 'Alerta').trim(),
        file: savedFile,
        url: `/sonidos/${savedFile}`
    };
    soundsConfig[category].push(item);
    saveJSON(SOUNDS_DB, soundsConfig);
    io.emit('soundsUpdated', soundsConfig);
    res.json({ ok: true, item });
});

app.post('/api/sounds/rename', (req, res) => {
    const { category, id, name } = req.body || {};
    if (!soundsConfig[category]) return res.status(400).json({ error: 'Categoría inválida' });
    const item = soundsConfig[category].find(s => s.id === id);
    if (!item) return res.status(404).json({ error: 'No encontrado' });
    item.name = String(name || item.name).trim();
    saveJSON(SOUNDS_DB, soundsConfig);
    io.emit('soundsUpdated', soundsConfig);
    res.json({ ok: true });
});

app.delete('/api/sounds/:category/:id', (req, res) => {
    const { category, id } = req.params;
    if (!soundsConfig[category]) return res.status(400).json({ error: 'Categoría inválida' });
    const idx = soundsConfig[category].findIndex(s => s.id === id);
    if (idx === -1) return res.status(404).json({ error: 'No encontrado' });
    const [removed] = soundsConfig[category].splice(idx, 1);
    const filePath = path.join(SOUNDS_DIR, removed.file);
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
    saveJSON(SOUNDS_DB, soundsConfig);
    io.emit('soundsUpdated', soundsConfig);
    res.json({ ok: true });
});

// Voz IA gratis desde el servidor
app.get('/tts', async (req, res) => {
    const texto = (req.query.text || '').trim();
    const voz = req.query.voice || 'es-AR-ElenaNeural';
    if (!texto) return res.status(400).send('Falta el texto');

    try {
        const tts = new MsEdgeTTS();
        await tts.setMetadata(voz, OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3);
        const { audioStream } = tts.toStream(texto);

        res.setHeader('Content-Type', 'audio/mpeg');
        audioStream.pipe(res);
        audioStream.on('error', () => {
            if (!res.headersSent) res.status(500).end();
        });
    } catch (err) {
        console.error('Error TTS:', err.message);
        if (!res.headersSent) res.status(500).send('Error generando voz');
    }
});

// OVERLAY UNIFICADO (1 sola URL transparente para OBS / Live Studio)
app.get('/overlay/todo', (req, res) => {
    res.send(`<!DOCTYPE html>
<html lang="es">
<head>
<meta charset="UTF-8">
<title>Studio Live Voice Overlay</title>
<script src="/socket.io/socket.io.js"></script>
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; font-family: system-ui, sans-serif; }
  html, body { width: 100%; height: 100%; background: transparent; overflow: hidden; color: #fff; }
  #stage { position: relative; width: 100%; height: 100%; }
  .item { position: absolute; transform-origin: top left; display: none; }
  .box {
    background: rgba(15, 23, 42, var(--bg-op, 0.85));
    border: 1px solid rgba(56, 189, 248, 0.45);
    border-radius: 14px;
    padding: 12px 15px;
    box-shadow: 0 8px 24px rgba(0,0,0,0.35);
    display: flex;
    flex-direction: column;
    justify-content: center;
  }
  .meta-box { width: 380px; }
  .gift-goal-box { width: 380px; border-color: rgba(251, 191, 36, 0.65); }
  .top { display: flex; justify-content: space-between; align-items: center; font-weight: bold; font-size: 16px; margin-bottom: 8px; gap: 8px; }
  .bar-bg { width: 100%; height: 18px; background: #0f172a; border-radius: 999px; overflow: hidden; border: 1px solid #334155; }
  .bar-fill { height: 100%; width: 0%; background: linear-gradient(90deg, #f43f5e, #fbbf24); transition: width 0.3s ease; }
  .bar-fill-gift { height: 100%; width: 0%; background: linear-gradient(90deg, #f59e0b, #22c55e); transition: width 0.3s ease; }
  .top-box { width: 220px; }
  .title { font-weight: bold; font-size: 14px; color: #fbbf24; margin-bottom: 6px; }
  .row { display: flex; justify-content: space-between; font-size: 13px; padding: 4px 0; border-bottom: 1px solid rgba(255,255,255,0.08); gap: 8px; }
  .row:last-child { border-bottom: none; }
  .row span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .info-box { font-size: 15px; line-height: 1.45; white-space: pre-line; border-color: rgba(251, 191, 36, 0.55); }
  .last-gift-box { border-color: rgba(244, 63, 94, 0.65); }
  .alert-box {
    border: 2px solid #38bdf8;
    text-align: center;
    font-size: 20px;
    font-weight: bold;
    padding: 16px 22px;
    background: rgba(15, 23, 42, 0.94);
  }
  .alert-sub { font-size: 15px; color: #fbbf24; margin-top: 5px; font-weight: normal; }
</style>
</head>
<body>
<div id="stage">
  <div id="ov_meta" class="item box meta-box">
    <div class="top"><span>❤️ Tap Taps</span><span id="metaTxt">0 / 1,000</span></div>
    <div class="bar-bg"><div class="bar-fill" id="metaFill"></div></div>
  </div>
  <div id="ov_giftGoal" class="item box gift-goal-box">
    <div class="top"><span id="giftGoalTitleTxt">🎁 Meta de Regalos</span><span id="giftGoalTxt">0 / 5,000</span></div>
    <div class="bar-bg"><div class="bar-fill-gift" id="giftGoalFill"></div></div>
  </div>
  <div id="ov_taps" class="item box top-box">
    <div class="title">❤️ TOP 3 TAP TAPS</div>
    <div id="tapsList"><div class="row"><span>Sin datos</span><b>-</b></div></div>
  </div>
  <div id="ov_donors" class="item box top-box">
    <div class="title">🪙 TOP 3 DONADORES</div>
    <div id="donorsList"><div class="row"><span>Sin datos</span><b>-</b></div></div>
  </div>
  <div id="ov_info" class="item box info-box"></div>
  <div id="ov_lastGift" class="item box last-gift-box">
    <div class="title" style="color:#fb7185;">🎁 ÚLTIMO REGALO</div>
    <div id="lastGiftTxt" style="font-size:14px;">Esperando regalo...</div>
  </div>
  <div id="ov_alertas" class="item box alert-box" style="opacity:0; transition: opacity 0.25s;">
    <div id="alMain"></div>
    <div id="alSub" class="alert-sub"></div>
  </div>
</div>
<script>
  const socket = io();
  let alertTimer = null;
  let showAlertas = true;

  function applyConfig(cfg) {
    if (!cfg) return;
    const op = cfg.bgOpacity !== undefined ? cfg.bgOpacity : 0.85;
    document.documentElement.style.setProperty('--bg-op', op);
    document.getElementById('ov_info').textContent = cfg.infoText || '';

    ['meta', 'giftGoal', 'taps', 'donors', 'info', 'alertas', 'lastGift'].forEach(k => {
      const it = cfg.items?.[k];
      const el = document.getElementById('ov_' + k);
      if (!it || !el) return;

      const x = Number(it.x) || 0;
      const y = Number(it.y) || 0;
      const s = Number(it.scale) || 1;
      const w = Number(it.width) || 0;
      const h = Number(it.height) || 0;

      if (w > 0) el.style.width = w + 'px';
      else el.style.width = '';
      if (h > 0) el.style.height = h + 'px';
      else el.style.height = '';

      if (x >= 70) {
        el.style.left = 'auto';
        el.style.right = Math.max(0, 100 - x) + '%';
        el.style.transformOrigin = 'top right';
      } else {
        el.style.right = 'auto';
        el.style.left = x + '%';
        el.style.transformOrigin = 'top left';
      }
      el.style.top = y + '%';
      el.style.transform = 'scale(' + s + ')';

      if (k === 'alertas') {
        showAlertas = !!it.show;
        el.style.display = showAlertas ? 'flex' : 'none';
      } else {
        el.style.display = it.show ? 'flex' : 'none';
      }
    });
  }

  function renderList(id, arr) {
    const el = document.getElementById(id);
    if (!arr || !arr.length) {
      el.innerHTML = '<div class="row"><span>Sin datos</span><b>-</b></div>';
      return;
    }
    el.innerHTML = arr.map((x, i) =>
      '<div class="row"><span>#' + (i + 1) + ' ' + x.user + '</span><b>' + x.total + '</b></div>'
    ).join('');
  }

  function showAlert(main, sub) {
    if (!showAlertas) return;
    const el = document.getElementById('ov_alertas');
    document.getElementById('alMain').textContent = main;
    document.getElementById('alSub').textContent = sub || '';
    el.style.display = 'flex';
    el.style.opacity = '1';
    clearTimeout(alertTimer);
    alertTimer = setTimeout(() => { el.style.opacity = '0'; }, 4500);
  }

  socket.on('overlayConfig', applyConfig);
  socket.on('stats', d => {
    const g = Math.max(1, d.likeGoal || 1000);
    const pct = Math.min(100, (d.totalLikes / g) * 100);
    document.getElementById('metaTxt').textContent = d.totalLikes.toLocaleString() + ' / ' + g.toLocaleString();
    document.getElementById('metaFill').style.width = pct + '%';

    const gg = Math.max(1, d.giftGoal || 5000);
    const gpct = Math.min(100, (d.totalCoins / gg) * 100);
    document.getElementById('giftGoalTitleTxt').textContent = d.giftGoalTitle || '🎁 Meta de Regalos';
    document.getElementById('giftGoalTxt').textContent = d.totalCoins.toLocaleString() + ' / ' + gg.toLocaleString();
    document.getElementById('giftGoalFill').style.width = gpct + '%';

    renderList('tapsList', d.topTappers);
    renderList('donorsList', d.topDonors);
    if (d.lastGift) {
      document.getElementById('lastGiftTxt').innerHTML = '<b>' + d.lastGift.usuario + '</b><br>' + d.lastGift.regalo;
    }
  });
  socket.on('follow', d => showAlert('🔔 ¡Nuevo seguidor!', d.usuario));
  socket.on('share', d => showAlert('📲 ¡Gracias por compartir!', d.usuario));
  socket.on('gift', d => {
    showAlert('🎁 ' + d.usuario, 'Envió ' + d.regalo);
    document.getElementById('lastGiftTxt').innerHTML = '<b>' + d.usuario + '</b><br>' + d.regalo;
  });
  socket.on('firstTap', d => showAlert('❤️ ¡Primeros Tap Taps!', 'Gracias, ' + d.usuario));
  socket.on('autoReply', d => showAlert('💬 ' + d.usuario, d.texto));
  socket.on('testAlert', () => showAlert('🔔 ¡Alerta de prueba!', 'Así se verá tu aviso en el Live'));
</script>
</body>
</html>`);
});

io.on('connection', (socket) => {
    console.log('📱 Pantalla conectada');
    emitStats();
    socket.emit('overlayConfig', overlayConfig);
    socket.emit('soundsUpdated', soundsConfig);
    socket.emit('globalVolume', globalVolume);

    socket.on('saveOverlayConfig', (cfg) => {
        if (!cfg || !cfg.items) return;
        overlayConfig = cfg;
        saveJSON(OVERLAY_DB, overlayConfig);
        io.emit('overlayConfig', overlayConfig);
    });

    socket.on('triggerTestAlert', () => io.emit('testAlert'));
    socket.on('triggerAutoReply', (payload) => io.emit('autoReply', payload));

    socket.on('setGoal', (g) => {
        const val = parseInt(g, 10);
        if (val >= 10) {
            likeGoal = val;
            persistGoals();
            emitStats();
        }
    });

    socket.on('setGiftGoal', (payload) => {
        if (payload && typeof payload === 'object') {
            if (payload.goal !== undefined) giftGoal = Math.max(10, parseInt(payload.goal, 10) || 5000);
            if (payload.title !== undefined) giftGoalTitle = String(payload.title).trim() || '🎁 Meta de Regalos';
            if (payload.keepCoins !== undefined) keepCoins = Boolean(payload.keepCoins);
            if (payload.keepLikes !== undefined) keepLikes = Boolean(payload.keepLikes);
        }
        persistGoals();
        emitStats();
    });

    socket.on('resetLikes', () => {
        totalLikes = 0;
        likesByUser = {};
        firstTappers = new Set();
        persistGoals();
        emitStats();
    });

    socket.on('resetCoins', () => {
        totalCoins = 0;
        coinsByUser = {};
        lastGiftData = null;
        persistGoals();
        emitStats();
    });

    socket.on('resetStats', () => resetLiveCounters(true));

    socket.on('conectar', (username) => {
        const cleanUser = username.replace('@', '').trim();
        if (!cleanUser) return;

        if (connection) connection.disconnect();
        resetLiveCounters(false);

        connection = new TikTokLiveConnection(cleanUser);

        connection.connect().then(() => {
            io.emit('estado', { conectado: true, usuario: cleanUser });
            console.log(`¡Conectado al Live de @${cleanUser}!`);
        }).catch(err => {
            io.emit('estado', { conectado: false, error: err.message });
            console.error('Error:', err.message);
        });

        connection.on('roomUser', data => {
            const count = Number(data?.viewerCount ?? 0);
            if (count >= 0) {
                viewerCount = count;
                if (viewerCount > peakViewers) peakViewers = viewerCount;
                emitStats();
            }
        });

        connection.on('chat', data => {
            const usuario = data.user?.nickname || data.user?.uniqueId || data.nickname || data.uniqueId || 'Alguien';
            const mensaje = data.comment || data.content || '';
            const followRole = data.followRole ?? data.user?.followRole ?? data.user?.followInfo?.followStatus ?? 0;
            const esSeguidor = Boolean(followRole >= 1 || data.isFollower);
            const esMod = Boolean(data.isModerator || data.user?.isModerator);
            const esSub = Boolean(data.isSubscriber || data.user?.isSubscriber);
            io.emit('chat', { usuario, mensaje, esSeguidor, esMod, esSub });
        });

        connection.on('follow', data => {
            const usuario = data.user?.nickname || data.user?.uniqueId || data.nickname || data.uniqueId || 'Alguien';
            io.emit('follow', { usuario });
        });

        connection.on('share', data => {
            const usuario = data.user?.nickname || data.user?.uniqueId || data.nickname || data.uniqueId || 'Alguien';
            io.emit('share', { usuario });
        });

        connection.on('like', data => {
            if (likeLogsCount < 5) {
                likeLogsCount++;
                console.log('LIKE RAW:', JSON.stringify({
                    likeCount: data?.likeCount,
                    totalLikeCount: data?.totalLikeCount,
                    totalLikes: data?.totalLikes,
                    keys: Object.keys(data || {})
                }));
            }

            const usuario = data?.user?.nickname || data?.user?.uniqueId || data?.nickname || data?.uniqueId || 'Usuario';
            const count = Number(data?.likeCount ?? data?.count ?? 1) || 1;
            const realTotal = Number(data?.totalLikeCount ?? data?.totalLikes ?? 0) || 0;

            if (keepLikes) {
                totalLikes += count;
            } else {
                if (realTotal > totalLikes) {
                    totalLikes = realTotal;
                } else {
                    totalLikes += count;
                }
            }

            likesByUser[usuario] = (likesByUser[usuario] || 0) + count;
            if (keepLikes) persistGoals();
            emitStats();

            if (!firstTappers.has(usuario)) {
                firstTappers.add(usuario);
                io.emit('firstTap', { usuario });
            }
        });

        connection.on('gift', data => {
            const usuario = data.user?.nickname || data.user?.uniqueId || data.nickname || data.uniqueId || 'Alguien';
            const regalo = data.giftName || data.gift?.name || 'un regalo';
            const coins = (data.diamondCount || 1) * (data.repeatCount || 1);
            totalCoins += coins;
            coinsByUser[usuario] = (coinsByUser[usuario] || 0) + coins;
            lastGiftData = { usuario, regalo, coins };
            if (keepCoins) persistGoals();
            emitStats();
            io.emit('gift', { usuario, regalo, coins });
        });
    });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, '0.0.0.0', () => {
    console.log(`✅ Servidor Studio Live Voice listo en http://localhost:${PORT}`);
});
