const express = require('express');
const http = require('http');
const fs = require('fs');
const path = require('path');
const { Server } = require('socket.io');
const { TikTokLiveConnection, RoomIdRouteConfig } = require('tiktok-live-connector');
const { MsEdgeTTS, OUTPUT_FORMAT } = require('msedge-tts');
const { createClient } = require('@supabase/supabase-js');

RoomIdRouteConfig.skipFetchRoomIdFromEulerRoute = true;

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.json({ limit: '15mb' }));

// Conexión a Supabase usando las variables de entorno en Railway/Render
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

function getDefaultOverlayConfig() {
    return {
        width: 1080,
        height: 1920,
        bgOpacity: 0.85,
        theme: 'classic',
        infoText: '🎮 Juego: Por definir\n🔑 Sala: - | Clave: -',
        items: {
            meta:     { show: true, x: 5,  y: 4,  scale: 1, width: 380, height: 0 },
            giftGoal: { show: true, x: 5,  y: 11, scale: 1, width: 380, height: 0 },
            taps:     { show: true, x: 5,  y: 20, scale: 1, width: 220, height: 0 },
            donors:   { show: true, x: 55, y: 20, scale: 1, width: 220, height: 0 },
            info:     { show: true, x: 5,  y: 38, scale: 1, width: 320, height: 0 },
            alertas:  { show: true, x: 10, y: 52, scale: 1, width: 340, height: 0 },
            bigGift:  { show: true, x: 5,  y: 30, scale: 1, width: 420, height: 0 },
            lastGift: { show: true, x: 5,  y: 68, scale: 1, width: 260, height: 0 },
            camFrame: { show: true, x: 5,  y: 72, scale: 1, width: 320, height: 240 }
        }
    };
}

// ==================== 50 FRASES DE AGRADECIMIENTO PARA DONADORES / MVP ====================
const DEFAULT_GREET_PHRASES = [
    '¡Qué alegría verte de vuelta, {usuario}! Gracias por apoyar siempre el live.',
    '¡Bienvenido {usuario}! Un crack por estar aquí acompañándonos.',
    '¡Gracias por pasarte, {usuario}! Tu apoyo hace que el directo sea mucho mejor.',
    '¡Llegó {usuario}! Gracias por estar presente y por toda la buena energía.',
    '¡Qué grande {usuario}! Gracias por tus donaciones y por no perderte el stream.',
    '¡Bienvenido a casa, {usuario}! Pásala genial en el directo de hoy.',
    '¡Gracias de corazón, {usuario}! Siempre es un gusto tenerte en el chat.',
    '¡Ey {usuario}, qué bueno verte por aquí! Gracias por ser parte de la comunidad.',
    '¡Muchísimas gracias por tu apoyo constante, {usuario}! Eres un verdadero MVP.',
    '¡Un saludo enorme para {usuario}! Gracias por llegar a romperla en el live.',
    '¡Qué crack que volviste, {usuario}! Ponte cómodo que esto apenas empieza.',
    '¡Gracias por entrar, {usuario}! Tu apoyo ayuda muchísimo a seguir creciendo.',
    '¡Qué honor tenerte aquí de nuevo, {usuario}! Mil gracias por tanto cariño.',
    '¡Llegó una leyenda del canal! Bienvenido, {usuario}, gracias por todo.',
    '¡Qué bueno tenerte en el chat, {usuario}! Eres clave en esta comunidad.',
    '¡Hola {usuario}! Gracias por regresar y por tu gran apoyo al canal.',
    '¡Siempre es un placer verte por aquí, {usuario}! Gracias por sumar buena vibra.',
    '¡Se prendió el live porque llegó {usuario}! Gracias por apoyar siempre.',
    '¡Qué alegría saludarte, {usuario}! Tus aportes significan muchísimo.',
    '¡Bienvenido de nuevo, {usuario}! Gracias por confiar en este espacio.',
    '¡Eres un grande, {usuario}! Gracias por estar firme en cada directo.',
    '¡Saludos especiales para {usuario}! Tu apoyo nos motiva a seguir mejorando.',
    '¡Qué sorpresa tan buena, {usuario}! Gracias por llegar y apoyar el stream.',
    '¡Aquí está nuestro crack, {usuario}! Gracias por cada detalle en el live.',
    '¡Gracias por volver, {usuario}! La sala se pone mejor cuando estás aquí.',
    '¡Qué gusto verte conectado, {usuario}! Gracias por apoyar este proyecto.',
    '¡Un aplauso para {usuario} que acaba de llegar! Gracias por todo tu apoyo.',
    '¡Bienvenido, {usuario}! Gracias por hacer que cada directo valga la pena.',
    '¡Hola {usuario}, qué bueno que llegaste! Eres parte fundamental del canal.',
    '¡Gracias infinitas, {usuario}! Siempre te recibimos con los brazos abiertos.',
    '¡Qué nivel tenerte aquí, {usuario}! Gracias por tus donaciones y buena energía.',
    '¡Llegó el MVP {usuario}! Ponte cómodo y disfruta del directo.',
    '¡Gracias por nunca fallar, {usuario}! Tu apoyo no pasa desapercibido.',
    '¡Qué bacano verte por acá, {usuario}! Gracias por la buena onda de siempre.',
    '¡Bienvenido a la partida, {usuario}! Gracias por respaldar este canal.',
    '¡Mil gracias por estar presente, {usuario}! Gente como tú hace grande el live.',
    '¡Saludos de oro para {usuario}! Gracias por acompañarnos un día más.',
    '¡Qué alegría que estés aquí, {usuario}! Tu apoyo nos impulsa muchísimo.',
    '¡Ya llegó {usuario}! Gracias por estar siempre al pie del cañón.',
    '¡Gracias por tomarte el tiempo de entrar, {usuario}! Eres un crack total.',
    '¡Qué bueno contar contigo, {usuario}! Gracias por toda tu generosidad.',
    '¡Bienvenido otra vez, {usuario}! Aquí siempre tienes tu lugar reservado.',
    '¡Un fuerte abrazo virtual para {usuario}! Gracias por tu apoyo incondicional.',
    '¡Qué placer verte en la lista de hoy, {usuario}! Mil gracias por estar aquí.',
    '¡Llegó la buena energía con {usuario}! Gracias por apoyar tanto al canal.',
    '¡Eres top, {usuario}! Gracias por entrar y acompañarnos en este directo.',
    '¡Qué lujo tenerte de vuelta, {usuario}! Gracias por cada aporte y mensaje.',
    '¡Hola, crack! Bienvenido {usuario}, gracias por hacer crecer esta familia.',
    '¡Gracias por llegar, {usuario}! Que disfrutes muchísimo el directo de hoy.',
    '¡Siempre agradecidos contigo, {usuario}! Qué bueno tenerte en el live.'
];

function getDefaultAutoReplyConfig() {
    return {
        enabled: true,
        chatReplyEnabled: true,
        donorGreetEnabled: true,
        cooldownSec: 8,
        gameName: '',
        roomName: '',
        roomKey: '',
        greetPhrases: [...DEFAULT_GREET_PHRASES],
        disabledPhrases: []
    };
}

function pickRandomGreetPhrase(room, usuario) {
    const cfg = room.autoReplyConfig || getDefaultAutoReplyConfig();
    const all = Array.isArray(cfg.greetPhrases) && cfg.greetPhrases.length
        ? cfg.greetPhrases
        : DEFAULT_GREET_PHRASES;
    const disabled = new Set(Array.isArray(cfg.disabledPhrases) ? cfg.disabledPhrases : []);
    const active = all.filter(p => p && p.trim() && !disabled.has(p));

    const pool = active.length ? active : DEFAULT_GREET_PHRASES;
    let idx = Math.floor(Math.random() * pool.length);
    if (pool.length > 1 && idx === room.lastGreetIndex) {
        idx = (idx + 1 + Math.floor(Math.random() * (pool.length - 1))) % pool.length;
    }
    room.lastGreetIndex = idx;
    const template = pool[idx];
    return template.replace(/\{usuario\}/gi, usuario);
}

function buildQuickChatReply(cfg, mensaje) {
    const msg = String(mensaje || '').toLowerCase();
    const game = (cfg.gameName || '').trim();
    const sala = (cfg.roomName || '').trim();
    const clave = (cfg.roomKey || '').trim();

    const pideClave = /\b(clave|contraseña|pass|password|pin|código|codigo)\b/i.test(msg);
    const pideSala = /\b(sala|server|servidor|room|mesa|partida|unirme|entrar|entro)\b/i.test(msg);
    const pideJuego = /\b(juego|jugando|llama|nombre del juego|game)\b/i.test(msg);

    if (!pideClave && !pideSala && !pideJuego) return null;

    if (pideClave && clave) {
        return sala
            ? `La sala es ${sala} y la clave es ${clave}.`
            : `La clave de la sala es ${clave}.`;
    }
    if (pideSala && sala) {
        return clave
            ? `La sala se llama ${sala} y la clave es ${clave}.`
            : `La sala se llama ${sala}.`;
    }
    if (pideJuego && game) {
        if (sala && clave) return `Estamos jugando ${game}. Sala: ${sala}, clave: ${clave}.`;
        if (sala) return `Estamos jugando ${game}. Sala: ${sala}.`;
        return `Estamos jugando ${game}.`;
    }
    return null;
}

// ==================== SALAS AISLADAS POR USUARIO (MULTI-TENANT) ====================
const rooms = new Map();

function getRoom(roomId) {
    const id = String(roomId || '').trim();
    if (!id) return null;
    if (!rooms.has(id)) {
        rooms.set(id, {
            roomId: id,
            connection: null,
            overlayConfig: getDefaultOverlayConfig(),
            autoReplyConfig: getDefaultAutoReplyConfig(),
            knownDonors: {},
            greetedDonors: new Set(),
            lastGreetIndex: -1,
            lastChatReplyAt: 0,
            lastGreetAt: 0,
            totalLikes: 0,
            totalCoins: 0,
            likeGoal: 1000,
            giftGoal: 5000,
            giftGoalTitle: '🎁 Meta de Regalos',
            keepLikes: false,
            keepCoins: true,
            viewerCount: 0,
            peakViewers: 0,
            totalViewersSet: new Set(),
            likesByUser: {},
            coinsByUser: {},
            firstTappers: new Set(),
            lastGiftData: null,
            globalVolume: 1.0
        });
    }
    return rooms.get(id);
}

function getTop3(obj) {
    return Object.entries(obj)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 3)
        .map(([user, total]) => ({ user, total }));
}

function emitStats(roomId) {
    const room = getRoom(roomId);
    if (!room) return;
    io.to(roomId).emit('stats', {
        totalLikes: room.totalLikes,
        totalCoins: room.totalCoins,
        likeGoal: room.likeGoal,
        giftGoal: room.giftGoal,
        giftGoalTitle: room.giftGoalTitle,
        keepLikes: room.keepLikes,
        keepCoins: room.keepCoins,
        viewerCount: room.viewerCount,
        peakViewers: room.peakViewers,
        totalViewers: room.totalViewersSet.size,
        topTappers: getTop3(room.likesByUser),
        topDonors: getTop3(room.coinsByUser),
        lastGift: room.lastGiftData
    });
}

function resetLiveCounters(roomId, forceAll = false) {
    const room = getRoom(roomId);
    if (!room) return;
    if (forceAll || !room.keepLikes) {
        room.totalLikes = 0;
        room.likesByUser = {};
        room.firstTappers = new Set();
    }
    if (forceAll || !room.keepCoins) {
        room.totalCoins = 0;
        room.coinsByUser = {};
        room.lastGiftData = null;
    }
    room.viewerCount = 0;
    room.peakViewers = 0;
    room.totalViewersSet = new Set();
    room.greetedDonors = new Set();
    emitStats(roomId);
}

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

    const room = getRoom(user.id);
    try {
        const { data, error } = await supabase
            .from('bot_configs')
            .select('settings, overlay_config, global_volume, updated_at')
            .eq('owner_id', user.id)
            .maybeSingle();

        if (error) return res.status(500).json({ error: error.message });

        if (data?.overlay_config && data.overlay_config.items) {
            room.overlayConfig = data.overlay_config;
        }
        if (data?.global_volume !== undefined && data.global_volume !== null) {
            room.globalVolume = Number(data.global_volume);
        }
        if (data?.settings?.autoReplyConfig) {
            room.autoReplyConfig = {
                ...getDefaultAutoReplyConfig(),
                ...data.settings.autoReplyConfig
            };
        }
        if (data?.settings?.knownDonors && typeof data.settings.knownDonors === 'object') {
            room.knownDonors = data.settings.knownDonors;
        }

        res.json({
            ok: true,
            settings: data?.settings || {},
            overlay_config: data?.overlay_config || room.overlayConfig,
            auto_reply_config: room.autoReplyConfig,
            global_volume: room.globalVolume
        });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/config', async (req, res) => {
    const user = await getAuthUser(req);
    if (!user) return res.status(401).json({ error: 'No autenticado' });

    const room = getRoom(user.id);
    const { settings, overlay_config, global_volume } = req.body || {};
    const payload = {
        owner_id: user.id,
        updated_at: new Date().toISOString()
    };
    if (settings !== undefined) {
        payload.settings = settings;
        if (settings.autoReplyConfig) {
            room.autoReplyConfig = {
                ...getDefaultAutoReplyConfig(),
                ...settings.autoReplyConfig
            };
            io.to(user.id).emit('autoReplyConfig', room.autoReplyConfig);
        }
        if (settings.knownDonors && typeof settings.knownDonors === 'object') {
            room.knownDonors = { ...room.knownDonors, ...settings.knownDonors };
        }
    }
    if (overlay_config !== undefined) {
        payload.overlay_config = overlay_config;
        room.overlayConfig = overlay_config;
        io.to(user.id).emit('overlayConfig', room.overlayConfig);
    }
    if (global_volume !== undefined) {
        const v = Math.max(0, Math.min(2, Number(global_volume)));
        payload.global_volume = v;
        room.globalVolume = v;
        io.to(user.id).emit('globalVolume', room.globalVolume);
    }

    try {
        const { error } = await supabase
            .from('bot_configs')
            .upsert(payload, { onConflict: 'owner_id' });
        if (error) return res.status(500).json({ error: error.message });
        res.json({ ok: true, global_volume: room.globalVolume, auto_reply_config: room.autoReplyConfig });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/volume/global', async (req, res) => {
    const user = await getAuthUser(req);
    if (!user) return res.status(401).json({ error: 'No autenticado' });

    const room = getRoom(user.id);
    const v = Math.max(0, Math.min(2, Number(req.body?.volume ?? 1)));
    room.globalVolume = v;
    io.to(user.id).emit('globalVolume', room.globalVolume);

    try {
        await supabase
            .from('bot_configs')
            .upsert({ owner_id: user.id, global_volume: v, updated_at: new Date().toISOString() }, { onConflict: 'owner_id' });
    } catch (e) {}

    res.json({ ok: true, global_volume: room.globalVolume });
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

// OVERLAY UNIFICADO (URL única por usuario con ?id=USER_ID + Auto-escalado 1080x1920)
app.get('/overlay/todo', (req, res) => {
    const roomId = String(req.query.id || '').trim();
    res.send(`<!DOCTYPE html>
<html lang="es">
<head>
<meta charset="UTF-8">
<title>Studio Live Voice Overlay</title>
<script src="/socket.io/socket.io.js"></script>
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; font-family: system-ui, -apple-system, sans-serif; }
  html, body { width: 100%; height: 100%; background: transparent; overflow: hidden; color: #fff; }
  #stage {
    position: absolute;
    top: 0;
    left: 0;
    width: 1080px;
    height: 1920px;
    transform-origin: top left;
  }
  .item { position: absolute; transform-origin: top left; display: none; }
  .box {
    background: rgba(15, 23, 42, var(--bg-op, 0.85));
    border: 1.5px solid rgba(56, 189, 248, 0.45);
    border-radius: 14px;
    padding: 12px 15px;
    box-shadow: 0 8px 24px rgba(0,0,0,0.35);
    display: flex;
    flex-direction: column;
    justify-content: center;
    transition: all 0.25s ease;
  }

  /* ====== MARCO DE CÁMARA (CENTRO 100% TRANSPARENTE EN TODOS LOS TEMAS) ====== */
  #ov_camFrame,
  .cam-frame-box {
    width: 320px;
    height: 240px;
    background: none !important;
    background-color: transparent !important;
    border-radius: 18px;
    border: 4px solid #38bdf8;
    box-shadow: 0 0 18px rgba(56, 189, 248, 0.45);
    position: absolute;
    pointer-events: none;
  }

  /* ====== 7 TEMAS PERSONALIZABLES ====== */
  body.theme-classic .box {
    background: rgba(15, 23, 42, var(--bg-op, 0.85));
    border: 1.5px solid rgba(56, 189, 248, 0.55);
    box-shadow: 0 8px 24px rgba(0,0,0,0.4);
  }
  body.theme-neon .box {
    background: rgba(9, 9, 18, var(--bg-op, 0.88));
    border: 2px solid #a855f7;
    box-shadow: 0 0 18px rgba(168, 85, 247, 0.65), inset 0 0 12px rgba(56, 189, 248, 0.25);
    text-shadow: 0 0 8px rgba(56, 189, 248, 0.6);
  }
  body.theme-neon #ov_camFrame {
    border: 4px solid #a855f7 !important;
    box-shadow: 0 0 22px rgba(168, 85, 247, 0.8), inset 0 0 14px rgba(56, 189, 248, 0.35) !important;
  }
  body.theme-minimal .box {
    background: transparent !important;
    border: none !important;
    box-shadow: none !important;
    text-shadow: 2px 2px 6px rgba(0,0,0,0.95), -1px -1px 4px rgba(0,0,0,0.9);
    padding: 6px 8px;
  }
  body.theme-minimal #ov_camFrame {
    border: 2px solid rgba(255, 255, 255, 0.7) !important;
    box-shadow: 0 0 10px rgba(0, 0, 0, 0.5) !important;
  }
  body.theme-tiktok .box {
    background: linear-gradient(135deg, rgba(15, 10, 24, var(--bg-op, 0.9)), rgba(24, 8, 22, var(--bg-op, 0.9)));
    border: 2px solid #00f2ea;
    box-shadow: -3px -3px 14px rgba(0, 242, 234, 0.4), 3px 3px 14px rgba(255, 0, 80, 0.45);
  }
  body.theme-tiktok #ov_camFrame {
    border: 4px solid #00f2ea !important;
    box-shadow: -4px -4px 18px rgba(0, 242, 234, 0.55), 4px 4px 18px rgba(255, 0, 80, 0.55) !important;
  }
  body.theme-gold .box {
    background: linear-gradient(145deg, rgba(20, 16, 8, var(--bg-op, 0.92)), rgba(10, 10, 12, var(--bg-op, 0.92)));
    border: 2px solid #f59e0b;
    box-shadow: 0 0 20px rgba(245, 158, 11, 0.45);
  }
  body.theme-gold #ov_camFrame {
    border: 4px solid #f59e0b !important;
    box-shadow: 0 0 22px rgba(245, 158, 11, 0.65) !important;
  }
  body.theme-christmas .box {
    background: linear-gradient(135deg, rgba(153, 27, 27, var(--bg-op, 0.9)), rgba(20, 83, 45, var(--bg-op, 0.9)));
    border: 2.5px solid #fbbf24;
    box-shadow: 0 0 18px rgba(251, 191, 36, 0.55), inset 0 0 10px rgba(255, 255, 255, 0.15);
  }
  body.theme-christmas #ov_camFrame {
    border: 4px dashed #fbbf24 !important;
    box-shadow: 0 0 20px rgba(220, 38, 38, 0.7), inset 0 0 14px rgba(22, 163, 74, 0.6) !important;
  }
  body.theme-rgb .box {
    border: 2.5px solid transparent;
    background: linear-gradient(rgba(15, 23, 42, var(--bg-op, 0.88)), rgba(15, 23, 42, var(--bg-op, 0.88))) padding-box,
                linear-gradient(90deg, #ff0055, #00f2ff, #a855f7, #ffea00, #ff0055) border-box;
    background-size: 300% 300%;
    animation: rgbBorder 3s linear infinite;
    box-shadow: 0 0 16px rgba(0, 242, 255, 0.35);
  }
  /* Borde RGB animado SIN rellenar el centro (funciona perfecto en OBS) */
  body.theme-rgb #ov_camFrame {
    border: none !important;
    background: none !important;
    box-shadow: 0 0 22px rgba(0, 242, 255, 0.45);
  }
  body.theme-rgb #ov_camFrame::before {
    content: "";
    position: absolute;
    inset: 0;
    border-radius: 18px;
    padding: 5px;
    background: linear-gradient(90deg, #ff0055, #00f2ff, #a855f7, #ffea00, #ff0055);
    background-size: 300% 300%;
    animation: rgbBorder 3s linear infinite;
    -webkit-mask:
      linear-gradient(#fff 0 0) content-box,
      linear-gradient(#fff 0 0);
    -webkit-mask-composite: xor;
    mask-composite: exclude;
    pointer-events: none;
  }
  @keyframes rgbBorder {
    0% { background-position: 0% 50%; }
    100% { background-position: 300% 50%; }
  }

  .meta-box { width: 380px; }
  .gift-goal-box { width: 380px; border-color: rgba(251, 191, 36, 0.65); }
  .top { display: flex; justify-content: space-between; align-items: center; font-weight: bold; font-size: 16px; margin-bottom: 8px; gap: 8px; }
  .bar-bg { width: 100%; height: 18px; background: rgba(0,0,0,0.55); border-radius: 999px; overflow: hidden; border: 1px solid rgba(255,255,255,0.2); }
  .bar-fill { height: 100%; width: 0%; background: linear-gradient(90deg, #f43f5e, #fbbf24); transition: width 0.3s ease; }
  .bar-fill-gift { height: 100%; width: 0%; background: linear-gradient(90deg, #f59e0b, #22c55e); transition: width 0.3s ease; }
  .top-box { width: 220px; }
  .title { font-weight: bold; font-size: 14px; color: #fbbf24; margin-bottom: 6px; }
  .row { display: flex; justify-content: space-between; font-size: 13px; padding: 4px 0; border-bottom: 1px solid rgba(255,255,255,0.08); gap: 8px; }
  .row:last-child { border-bottom: none; }
  .row span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .info-box { font-size: 15px; line-height: 1.45; white-space: pre-line; }
  .last-gift-box { border-color: rgba(244, 63, 94, 0.65); }
  .alert-box {
    text-align: center;
    font-size: 20px;
    font-weight: bold;
    padding: 16px 22px;
  }
  .alert-sub { font-size: 15px; color: #fbbf24; margin-top: 5px; font-weight: normal; }

  #ov_bigGift {
    width: 420px;
    text-align: center;
    align-items: center;
    justify-content: center;
    padding: 24px 20px;
    border-radius: 22px;
    background: radial-gradient(circle at top, rgba(245, 158, 11, 0.35), rgba(15, 23, 42, 0.94) 65%);
    border: 2.5px solid #fbbf24;
    box-shadow: 0 0 40px rgba(251, 191, 36, 0.65), 0 0 80px rgba(244, 63, 94, 0.35);
    opacity: 0;
    pointer-events: none;
    transition: opacity 0.3s ease;
    overflow: visible;
  }
  #ov_bigGift.show-anim {
    opacity: 1;
    animation: bigGiftPop 0.6s cubic-bezier(0.18, 1.35, 0.4, 1) forwards;
  }
  @keyframes bigGiftPop {
    0% { transform: scale(0.35) rotate(-4deg); opacity: 0; }
    70% { transform: scale(1.06) rotate(1deg); opacity: 1; }
    100% { transform: scale(var(--bg-scale, 1)) rotate(0deg); opacity: 1; }
  }
  .big-gift-img-wrap {
    width: 120px;
    height: 120px;
    display: flex;
    align-items: center;
    justify-content: center;
    margin: 0 auto 10px;
    position: relative;
  }
  .big-gift-img-wrap img {
    max-width: 100%;
    max-height: 100%;
    object-fit: contain;
    filter: drop-shadow(0 0 18px rgba(251, 191, 36, 0.85));
    animation: floatGift 2.2s ease-in-out infinite;
  }
  .big-gift-emoji {
    font-size: 84px;
    filter: drop-shadow(0 0 18px rgba(251, 191, 36, 0.85));
    animation: floatGift 2.2s ease-in-out infinite;
  }
  @keyframes floatGift {
    0%, 100% { transform: translateY(0) scale(1); }
    50% { transform: translateY(-8px) scale(1.08); }
  }
  .big-gift-thanks {
    font-size: 26px;
    font-weight: 900;
    color: #fef08a;
    text-shadow: 0 2px 12px rgba(245, 158, 11, 0.9);
    margin-bottom: 4px;
  }
  .big-gift-name {
    font-size: 19px;
    font-weight: 700;
    color: #fff;
  }
  .big-gift-coins {
    display: inline-block;
    margin-top: 8px;
    padding: 4px 12px;
    border-radius: 999px;
    background: rgba(245, 158, 11, 0.25);
    border: 1px solid #fbbf24;
    font-size: 14px;
    font-weight: bold;
    color: #fde047;
  }
  .confetti-dot {
    position: fixed;
    width: 10px;
    height: 10px;
    border-radius: 50%;
    pointer-events: none;
    z-index: 999;
    animation: confettiFall 2.2s ease-out forwards;
  }
  @keyframes confettiFall {
    0% { transform: translateY(-20px) scale(1); opacity: 1; }
    100% { transform: translateY(90vh) rotate(540deg) scale(0.4); opacity: 0; }
  }
</style>
</head>
<body class="theme-classic">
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
  <div id="ov_camFrame" class="item cam-frame-box"></div>
  <div id="ov_alertas" class="item box alert-box" style="opacity:0; transition: opacity 0.25s;">
    <div id="alMain"></div>
    <div id="alSub" class="alert-sub"></div>
  </div>
  <div id="ov_bigGift" class="item">
    <div class="big-gift-img-wrap" id="bigGiftMedia">
      <div class="big-gift-emoji">🎁</div>
    </div>
    <div class="big-gift-thanks" id="bigGiftThanks">¡Gracias!</div>
    <div class="big-gift-name" id="bigGiftName">Envió un regalo</div>
    <div class="big-gift-coins" id="bigGiftCoins">🪙 0 monedas</div>
  </div>
</div>
<script>
  const ROOM_ID = ${JSON.stringify(roomId)};
  const socket = io();
  socket.on('connect', () => {
    if (ROOM_ID) socket.emit('joinRoom', ROOM_ID);
  });

  // Auto-escalado proporcional del lienzo
  let baseWidth = 1080;
  let baseHeight = 1920;
  function autoScaleStage() {
    const stage = document.getElementById('stage');
    stage.style.width = baseWidth + 'px';
    stage.style.height = baseHeight + 'px';
    const scaleX = window.innerWidth / baseWidth;
    const scaleY = window.innerHeight / baseHeight;
    const scale = Math.min(scaleX, scaleY);
    stage.style.transformOrigin = 'top left';
    stage.style.transform = 'scale(' + scale + ')';
  }
  window.addEventListener('resize', autoScaleStage);
  autoScaleStage();

  let alertTimer = null;
  let bigGiftTimer = null;
  let showAlertas = true;
  let showBigGift = true;

  function applyConfig(cfg) {
    if (!cfg) return;
    if (cfg.width && cfg.height) {
      baseWidth = Number(cfg.width) || 1080;
      baseHeight = Number(cfg.height) || 1920;
      autoScaleStage();
    }
    const op = cfg.bgOpacity !== undefined ? cfg.bgOpacity : 0.85;
    document.documentElement.style.setProperty('--bg-op', op);
    document.body.className = 'theme-' + (cfg.theme || 'classic');
    document.getElementById('ov_info').textContent = cfg.infoText || '';

    ['meta', 'giftGoal', 'taps', 'donors', 'info', 'alertas', 'bigGift', 'lastGift', 'camFrame'].forEach(k => {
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
      if (k === 'bigGift') {
        el.style.setProperty('--bg-scale', s);
        showBigGift = !!it.show;
        el.style.display = showBigGift ? 'flex' : 'none';
      } else if (k === 'alertas') {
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

  function lanzarConfeti() {
    const colores = ['#fbbf24', '#f43f5e', '#38bdf8', '#a855f7', '#22c55e', '#00f2ea'];
    for (let i = 0; i < 28; i++) {
      const dot = document.createElement('div');
      dot.className = 'confetti-dot';
      dot.style.left = Math.random() * 100 + 'vw';
      dot.style.top = (Math.random() * 15) + 'vh';
      dot.style.background = colores[Math.floor(Math.random() * colores.length)];
      dot.style.animationDuration = (1.6 + Math.random() * 1.2) + 's';
      document.body.appendChild(dot);
      setTimeout(() => dot.remove(), 3000);
    }
  }

  function showBigGiftAlert(d) {
    if (!showBigGift) return;
    const el = document.getElementById('ov_bigGift');
    const media = document.getElementById('bigGiftMedia');
    media.innerHTML = '';
    if (d.giftPictureUrl) {
      const img = document.createElement('img');
      img.src = d.giftPictureUrl;
      img.alt = 'regalo';
      img.onerror = function() {
        media.innerHTML = '<div class="big-gift-emoji">🎁</div>';
      };
      media.appendChild(img);
    } else {
      media.innerHTML = '<div class="big-gift-emoji">🎁</div>';
    }
    const cant = d.repeatCount && d.repeatCount > 1 ? ' x' + d.repeatCount : '';
    document.getElementById('bigGiftThanks').textContent = '¡Gracias, ' + d.usuario + '!';
    document.getElementById('bigGiftName').textContent = 'Envió ' + d.regalo + cant;
    document.getElementById('bigGiftCoins').textContent = '🪙 ' + Number(d.coins || 0).toLocaleString() + ' monedas';

    el.style.display = 'flex';
    el.classList.remove('show-anim');
    void el.offsetWidth;
    el.classList.add('show-anim');
    lanzarConfeti();

    clearTimeout(bigGiftTimer);
    bigGiftTimer = setTimeout(() => {
      el.classList.remove('show-anim');
      el.style.opacity = '0';
    }, 5500);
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
    document.getElementById('lastGiftTxt').innerHTML = '<b>' + d.usuario + '</b><br>' + d.regalo;
    showBigGiftAlert(d);
  });
  socket.on('firstTap', d => showAlert('❤️ ¡Primeros Tap Taps!', 'Gracias, ' + d.usuario));
  socket.on('autoReply', d => showAlert('💬 ' + d.usuario, d.texto));
  socket.on('testAlert', () => showAlert('🔔 ¡Alerta de prueba!', 'Así se verá tu aviso en el Live'));
  socket.on('testBigGift', () => showBigGiftAlert({
    usuario: 'EspectadorVIP',
    regalo: 'Galaxia',
    coins: 1000,
    repeatCount: 1,
    giftPictureUrl: ''
  }));
</script>
</body>
</html>`);
});

io.on('connection', (socket) => {
    console.log('📱 Pantalla conectada:', socket.id);

    socket.on('joinRoom', (roomId) => {
        const cleanRoomId = String(roomId || '').trim();
        if (!cleanRoomId) return;

        if (socket.data.roomId) {
            socket.leave(socket.data.roomId);
        }
        socket.data.roomId = cleanRoomId;
        socket.join(cleanRoomId);

        const room = getRoom(cleanRoomId);
        emitStats(cleanRoomId);
        socket.emit('overlayConfig', room.overlayConfig);
        socket.emit('autoReplyConfig', room.autoReplyConfig);
        socket.emit('soundsUpdated', soundsConfig);
        socket.emit('globalVolume', room.globalVolume);
    });

    socket.on('saveOverlayConfig', (cfg) => {
        const roomId = socket.data.roomId;
        if (!roomId || !cfg || !cfg.items) return;
        const room = getRoom(roomId);
        room.overlayConfig = cfg;
        io.to(roomId).emit('overlayConfig', room.overlayConfig);
    });

    socket.on('saveAutoReplyConfig', (cfg) => {
        const roomId = socket.data.roomId;
        if (!roomId || !cfg || typeof cfg !== 'object') return;
        const room = getRoom(roomId);
        room.autoReplyConfig = {
            ...getDefaultAutoReplyConfig(),
            ...room.autoReplyConfig,
            ...cfg,
            cooldownSec: Math.max(2, Math.min(120, Number(cfg.cooldownSec) || 8))
        };
        io.to(roomId).emit('autoReplyConfig', room.autoReplyConfig);
    });

    socket.on('testAutoReply', (payload) => {
        const roomId = socket.data.roomId;
        const room = roomId ? getRoom(roomId) : { autoReplyConfig: getDefaultAutoReplyConfig(), lastGreetIndex: -1 };
        const modo = payload && payload.modo === 'saludo' ? 'saludo' : 'chat';
        const usuario = (payload && payload.usuario ? String(payload.usuario) : 'EspectadorPrueba').trim();

        if (modo === 'saludo') {
            const texto = pickRandomGreetPhrase(room, usuario);
            socket.emit('testAutoReplyResult', { ok: true, modo, texto });
            return;
        }

        const pregunta = (payload && payload.texto ? String(payload.texto) : '¿Cuál es la clave de la sala?').trim();
        const respuesta = buildQuickChatReply(room.autoReplyConfig, pregunta);
        if (!respuesta) {
            socket.emit('testAutoReplyResult', {
                ok: false,
                modo,
                error: 'Llena al menos el nombre del juego, la sala o la clave, y pregunta por alguno de esos tres.'
            });
            return;
        }
        socket.emit('testAutoReplyResult', { ok: true, modo, texto: respuesta });
    });

    socket.on('triggerTestAlert', () => {
        if (socket.data.roomId) io.to(socket.data.roomId).emit('testAlert');
    });

    socket.on('triggerTestBigGift', () => {
        if (socket.data.roomId) io.to(socket.data.roomId).emit('testBigGift');
    });

    socket.on('triggerAutoReply', (payload) => {
        if (socket.data.roomId) io.to(socket.data.roomId).emit('autoReply', payload);
    });

    socket.on('setGoal', (g) => {
        const roomId = socket.data.roomId;
        if (!roomId) return;
        const room = getRoom(roomId);
        const val = parseInt(g, 10);
        if (val >= 10) {
            room.likeGoal = val;
            emitStats(roomId);
        }
    });

    socket.on('setGiftGoal', (payload) => {
        const roomId = socket.data.roomId;
        if (!roomId) return;
        const room = getRoom(roomId);
        if (payload && typeof payload === 'object') {
            if (payload.goal !== undefined) room.giftGoal = Math.max(10, parseInt(payload.goal, 10) || 5000);
            if (payload.title !== undefined) room.giftGoalTitle = String(payload.title).trim() || '🎁 Meta de Regalos';
            if (payload.keepCoins !== undefined) room.keepCoins = Boolean(payload.keepCoins);
            if (payload.keepLikes !== undefined) room.keepLikes = Boolean(payload.keepLikes);
        }
        emitStats(roomId);
    });

    socket.on('resetLikes', () => {
        const roomId = socket.data.roomId;
        if (!roomId) return;
        const room = getRoom(roomId);
        room.totalLikes = 0;
        room.likesByUser = {};
        room.firstTappers = new Set();
        emitStats(roomId);
    });

    socket.on('resetCoins', () => {
        const roomId = socket.data.roomId;
        if (!roomId) return;
        const room = getRoom(roomId);
        room.totalCoins = 0;
        room.coinsByUser = {};
        room.lastGiftData = null;
        emitStats(roomId);
    });

    socket.on('resetStats', () => {
        if (socket.data.roomId) resetLiveCounters(socket.data.roomId, true);
    });

    socket.on('conectar', (username) => {
        const roomId = socket.data.roomId;
        if (!roomId) {
            socket.emit('estado', { conectado: false, error: 'Inicia sesión primero' });
            return;
        }
        const cleanUser = String(username || '').replace('@', '').trim();
        if (!cleanUser) return;

        const room = getRoom(roomId);
        if (room.connection) {
            try { room.connection.disconnect(); } catch (e) {}
            room.connection = null;
        }
        resetLiveCounters(roomId, false);

        const conn = new TikTokLiveConnection(cleanUser, {
            processInitialData: true,
            enableExtendedGiftInfo: false
        });
        room.connection = conn;

        conn.connect().then((state) => {
            io.to(roomId).emit('estado', { conectado: true, usuario: cleanUser });
            console.log(`[${roomId}] ¡Conectado al Live de @${cleanUser}!`);
            const initialViewers = Number(state?.roomInfo?.user_count ?? state?.roomInfo?.viewerCount ?? 0);
            if (initialViewers > 0) {
                room.viewerCount = initialViewers;
                if (room.viewerCount > room.peakViewers) room.peakViewers = room.viewerCount;
                emitStats(roomId);
            }
        }).catch(err => {
            io.to(roomId).emit('estado', { conectado: false, error: err.message });
            console.error(`[${roomId}] Error:`, err.message);
        });

        // Evento de entrada: suma al total de espectadores únicos + saludo aleatorio instantáneo a donadores/MVP
        conn.on('member', (data) => {
            const uniqueId = String(data?.user?.uniqueId || data?.uniqueId || data?.user?.nickname || '').trim();
            const usuario = data?.user?.nickname || uniqueId || 'Alguien';
            if (uniqueId) {
                room.totalViewersSet.add(uniqueId);
                emitStats(roomId);
            }

            if (!room.autoReplyConfig.enabled || !room.autoReplyConfig.donorGreetEnabled) return;
            const totalDonated = (room.coinsByUser[usuario] || 0) + (room.knownDonors[usuario] || 0);
            if (totalDonated <= 0) return;
            if (room.greetedDonors.has(usuario)) return;

            const now = Date.now();
            const cooldownMs = (Number(room.autoReplyConfig.cooldownSec) || 8) * 1000;
            if (now - room.lastGreetAt < cooldownMs) return;

            room.greetedDonors.add(usuario);
            room.lastGreetAt = now;

            const textoFinal = pickRandomGreetPhrase(room, usuario);
            io.to(roomId).emit('autoReply', { usuario, texto: textoFinal, tipo: 'saludo_donador' });
        });

        conn.on('roomUser', data => {
            const count = Number(
                data?.viewerCount ??
                data?.total ??
                data?.totalUser ??
                data?.userCount ??
                data?.roomUserCount ??
                0
            );
            if (!isNaN(count) && count >= 0) {
                room.viewerCount = count;
                if (room.viewerCount > room.peakViewers) room.peakViewers = room.viewerCount;
                emitStats(roomId);
            }
        });

        conn.on('chat', (data) => {
            const uniqueId = String(data?.user?.uniqueId || data?.uniqueId || '').trim();
            const usuario = data.user?.nickname || uniqueId || data.nickname || 'Alguien';
            const mensaje = String(data.comment || data.content || '').trim();
            const followRole = data.followRole ?? data.user?.followRole ?? data.user?.followInfo?.followStatus ?? 0;
            const esSeguidor = Boolean(followRole >= 1 || data.isFollower);
            const esMod = Boolean(data.isModerator || data.user?.isModerator);
            const esSub = Boolean(data.isSubscriber || data.user?.isSubscriber);

            if (uniqueId) room.totalViewersSet.add(uniqueId);
            io.to(roomId).emit('chat', { usuario, mensaje, esSeguidor, esMod, esSub });

            // Respuesta automática instantánea (juego, sala, clave)
            if (!room.autoReplyConfig.enabled || !room.autoReplyConfig.chatReplyEnabled) return;
            if (!mensaje || mensaje.length < 3) return;

            const respuesta = buildQuickChatReply(room.autoReplyConfig, mensaje);
            if (!respuesta) return;

            const now = Date.now();
            const cooldownMs = (Number(room.autoReplyConfig.cooldownSec) || 8) * 1000;
            if (now - room.lastChatReplyAt < cooldownMs) return;

            room.lastChatReplyAt = now;
            io.to(roomId).emit('autoReply', { usuario, texto: respuesta, tipo: 'respuesta_rapida' });
        });

        conn.on('follow', data => {
            const usuario = data.user?.nickname || data.user?.uniqueId || data.nickname || data.uniqueId || 'Alguien';
            io.to(roomId).emit('follow', { usuario });
        });

        conn.on('share', data => {
            const usuario = data.user?.nickname || data.user?.uniqueId || data.nickname || data.uniqueId || 'Alguien';
            io.to(roomId).emit('share', { usuario });
        });

        conn.on('like', data => {
            const uniqueId = String(data?.user?.uniqueId || data?.uniqueId || '').trim();
            const usuario = data?.user?.nickname || uniqueId || data?.nickname || 'Usuario';
            const count = Number(data?.likeCount ?? data?.count ?? 1) || 1;
            const realTotal = Number(data?.totalLikeCount ?? data?.totalLikes ?? 0) || 0;

            if (uniqueId) room.totalViewersSet.add(uniqueId);

            if (room.keepLikes) {
                room.totalLikes += count;
            } else {
                if (realTotal > room.totalLikes) {
                    room.totalLikes = realTotal;
                } else {
                    room.totalLikes += count;
                }
            }

            room.likesByUser[usuario] = (room.likesByUser[usuario] || 0) + count;
            emitStats(roomId);

            if (!room.firstTappers.has(usuario)) {
                room.firstTappers.add(usuario);
                io.to(roomId).emit('firstTap', { usuario });
            }
        });

        conn.on('gift', data => {
            const uniqueId = String(data?.user?.uniqueId || data?.uniqueId || '').trim();
            const usuario = data.user?.nickname || uniqueId || data.nickname || 'Alguien';
            const regalo = data.giftName || data.gift?.name || 'un regalo';
            const repeatCount = Number(data.repeatCount || 1);
            const coins = Number(data.diamondCount || 1) * repeatCount;
            const giftPictureUrl =
                data.giftPictureUrl ||
                data.gift?.image?.urlList?.[0] ||
                data.giftDetails?.giftImage?.urlList?.[0] ||
                '';

            if (uniqueId) room.totalViewersSet.add(uniqueId);

            room.totalCoins += coins;
            room.coinsByUser[usuario] = (room.coinsByUser[usuario] || 0) + coins;
            room.knownDonors[usuario] = (room.knownDonors[usuario] || 0) + coins;
            room.lastGiftData = { usuario, regalo, coins, giftPictureUrl, repeatCount };
            emitStats(roomId);
            io.to(roomId).emit('gift', { usuario, regalo, coins, giftPictureUrl, repeatCount });
        });
    });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, '0.0.0.0', () => {
    console.log(`✅ Servidor Studio Live Voice multi-usuario listo en http://localhost:${PORT}`);
});
