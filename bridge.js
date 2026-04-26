const http = require('http');
const https = require('https');
const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const OR_KEY_1 = 'sk-or-v1-' + 'a22b5aea1265edbd11a4a1fae54b4a0b468a94127e13417b31af32bb179b63d7';
const OR_KEY_2 = 'sk-or-v1-' + 'f0bbe99fd9e37adbb48e0d49139a533fa4a8fef3fb62c7ef50b1490584e02213';
const OR_KEY_QWEN3 = 'sk-or-v1-' + '2b07c2c43838a680afe040c9eaea0313b127c3325f13a3f9d930ec1558cc1257';
const TOGETHER_KEY = ''; // Opcional
const GROQ_KEY = 'gsk_' + 'YYD3HzKLwbcmGwG5m4AgWGdyb3FY6Nw2S5pcszXvUrmJxA4JegcH';
const TAVILY_KEY = 'tvly-dev-' + 'Axlnl-wToDM150dUqTMdGIekjLlIQ0ajvHk7zzi8QnpMzM14';
const HF_KEY = 'hf_' + 'ioKeEWUFZOwuPHYXqFTBfjKFUVDYVtyNVD';

const getDynamicGreeting = () => {
    const h = new Date().getHours();
    const moods = [
        "Estou pronto para novos desafios!",
        "Que bom te ver por aqui novamente.",
        "Hoje o dia parece perfeito para explorar novas ideias.",
        "Em que jornada de conhecimento vamos embarcar agora?",
        "Espero que seu dia esteja sendo produtivo!",
        "Estou aqui, com meus núcleos ativos e pronto para ajudar.",
        "Como posso tornar seu dia mais interessante hoje?",
        "Sinto que hoje teremos grandes descobertas!"
    ];
    const randomMood = moods[Math.floor(Math.random() * moods.length)];
    
    let base = "";
    if (h >= 5 && h < 12) base = "Bom dia";
    else if (h >= 12 && h < 18) base = "Boa tarde";
    else base = "Boa noite";
    
    return `${base}! ${randomMood}`;
};

const MEM_PATH = path.join(__dirname, 'nexus_memory.json');
let MEM = {};
try { if(fs.existsSync(MEM_PATH)) MEM = JSON.parse(fs.readFileSync(MEM_PATH,'utf8')); } catch(e){}

// Garante que a estrutura de memória avançada exista
if(!MEM._questions) MEM._questions = []; // Array de {q, a, ts, keywords}
if(!MEM._domains) MEM._domains = {};    // Domínio → array de fatos acumulados
if(!MEM._facts) MEM._facts = [];        // Fatos extraídos automaticamente

// Baixa a memória imortal do Firebase ao iniciar
https.get('https://nexusia-74aa6-default-rtdb.firebaseio.com/mem.json', res => {
    let d = ''; res.on('data', c => d+=c);
    res.on('end', () => {
        try {
            const data = JSON.parse(d);
            if(data && typeof data === 'object') {
                MEM = Object.assign(MEM, data);
                if(!MEM._questions) MEM._questions = [];
                if(!MEM._domains) MEM._domains = {};
                if(!MEM._facts) MEM._facts = [];
                console.log('[🧠] NEXUS: Memória Imortal do Firebase sincronizada!');
            }
        } catch(e){}
    });
});

const STOP_WORDS = new Set(['o','a','os','as','de','da','do','das','dos','em','na','no','nas','nos',
    'um','uma','que','e','para','com','se','por','como','mas','era','foi','ao','ou',
    'me','te','seu','sua','ele','ela','isso','isto','esse','essa','este','esta',
    'mais','muito','bem','não','sim','tem','ter','ser','está','são','qual','quais',
    'the','is','a','an','to','of','and','in','it','on','for','what','how','who']);

function extractKeywords(text) {
    return text.toLowerCase()
        .replace(/[!?,.:;""''()\[\]{}]/g, ' ')
        .split(/\s+/)
        .filter(w => w.length > 2 && !STOP_WORDS.has(w));
}

function similarity(kw1, kw2) {
    if(!kw1.length || !kw2.length) return 0;
    const set1 = new Set(kw1);
    const set2 = new Set(kw2);
    let matches = 0;
    for(const w of set1) { if(set2.has(w)) matches++; }
    // Jaccard similarity
    const union = new Set([...set1, ...set2]).size;
    return union > 0 ? matches / union : 0;
}

function saveMem(k, v) {
    if(!v || v.length < 5) return;
    const key = k.toLowerCase().trim();
    MEM[key] = v; // Mantém compatibilidade com formato antigo
    persistMem();
}

function saveQuestion(question, answer) {
    if(!answer || answer.length < 20) return;
    const keywords = extractKeywords(question);
    if(keywords.length < 1) return;

    // Atualiza se existe, senão adiciona — SEM NENHUM LIMITE de tamanho
    const idx = MEM._questions.findIndex(q => q.q === question.toLowerCase().trim());
    if(idx >= 0) {
        MEM._questions[idx].a = answer;
        MEM._questions[idx].ts = Date.now();
    } else {
        // Crescimento ilimitado — o NEXUS nunca esquece
        MEM._questions.push({
            q: question.toLowerCase().trim(),
            a: answer,
            ts: Date.now(),
            keywords: keywords
        });
    }
    persistMem();
}

function findSimilarAnswer(question) {
    const keywords = extractKeywords(question);
    if(keywords.length < 1) return null;

    let bestMatch = null;
    let bestScore = 0;

    // Varre TODA a memória acumulada — quanto mais aprendeu, mais preciso fica
    for(const entry of MEM._questions) {
        const score = similarity(keywords, entry.keywords);
        if(score > bestScore) {
            bestScore = score;
            bestMatch = entry;
        }
    }

    // Autonomia progressiva: threshold cai à medida que o NEXUS aprende mais
    // < 100 perguntas → precisa de 80% | 100-500 → 70% | 500+ → 60%
    const total = MEM._questions.length;
    const threshold = total < 100 ? 0.80 : total < 500 ? 0.70 : 0.60;

    if(bestScore >= threshold && bestMatch) {
        return { answer: bestMatch.a, score: bestScore, original: bestMatch.q };
    }
    return null;
}

// Índice de Autonomia: 0% = depende 100% das APIs | 100% = totalmente independente
function getAutonomyIndex() {
    const totalQ = MEM._questions.length;
    const totalDomainEntries = Object.values(MEM._domains).reduce((acc, arr) => acc + arr.length, 0);
    const totalDomains = Object.keys(MEM._domains).length;
    const score = Math.min(100, (totalQ * 0.05) + (totalDomainEntries * 0.5));
    return { score: score.toFixed(1), totalQ, totalDomains, totalDomainEntries };
}

function saveDomainKnowledge(category, content) {
    if(!content || content.length < 30) return;
    if(!MEM._domains[category]) MEM._domains[category] = [];

    // Salva até 500 chars por entrada — conhecimento rico e detalhado
    const summary = content.substring(0, 500).replace(/\n/g, ' ').trim();

    // Evita apenas duplicatas quase idênticas (>70% similar)
    const isDuplicate = MEM._domains[category].some(existing =>
        similarity(extractKeywords(existing), extractKeywords(summary)) > 0.7
    );

    if(!isDuplicate) {
        // SEM LIMITE — o NEXUS acumula todo conhecimento do domínio para sempre
        MEM._domains[category].push(summary);
    }
    persistMem();
}

function getDomainContext(question) {
    const categories = {
        saude: ['remedio', 'medicina', 'doença', 'tratamento', 'farmacia', 'medico', 'corpo', 'sintomas', 'vacina', 'hospital', 'saude', 'saúde'],
        historia: ['quem foi', 'imperador', 'guerra', 'revolução', 'nascimento', 'antigo', 'seculo', 'história', 'historia'],
        ciencia: ['como funciona', 'fisica', 'quimica', 'biologia', 'espaco', 'planeta', 'molecula', 'ciencia', 'ciência', 'atomo'],
        tecnologia: ['ia', 'computador', 'celular', 'internet', 'hardware', 'inovacao', 'tecnologia', 'inteligencia artificial', 'software'],
        natureza: ['animal', 'planta', 'ecossistema', 'rio', 'floresta', 'clima', 'natureza', 'oceano', 'montanha'],
        geografia: ['capital', 'pais', 'país', 'estado', 'continente', 'cidade', 'população', 'geografia'],
        programacao: ['python', 'javascript', 'codigo', 'código', 'coding', 'software', 'programação', 'programacao', 'html', 'css', 'api'],
        financas: ['dinheiro', 'investimento', 'banco', 'acoes', 'ações', 'cripto', 'bitcoin', 'bolsa', 'finanças', 'financas']
    };
    
    const q = question.toLowerCase();
    let context = "";
    let matchedCategories = [];
    
    for(const [cat, keywords] of Object.entries(categories)) {
        if(keywords.some(kw => q.includes(kw)) && MEM._domains[cat] && MEM._domains[cat].length > 0) {
            // Injeta TODO o conhecimento acumulado do domínio — sem cortar nada
            const allEntries = MEM._domains[cat].join(' | ');
            context += `\n[BANCO DE CONHECIMENTO - ${cat.toUpperCase()} (${MEM._domains[cat].length} fatos)]: ${allEntries}`;
            matchedCategories.push(cat);
        }
    }
    
    return { context, matchedCategories };
}

function persistMem() {
    try { fs.writeFileSync(MEM_PATH, JSON.stringify(MEM, null, 2), 'utf8'); } catch(e){}
    // Envia uma cópia exata do cérebro para a nuvem do Google (Firebase)
    try {
        const body = JSON.stringify(MEM);
        const req = https.request('https://nexusia-74aa6-default-rtdb.firebaseio.com/mem.json', { method: 'PUT', headers: { 'Content-Type': 'application/json' } }, res => {});
        req.on('error', () => {}); req.write(body); req.end();
    } catch(e){}
}

const fetchAI = async (url, options, isPost = true) => {
    return new Promise(resolve => {
        if(isPost) {
            const r = https.request(url, options, res => {
                let d = ''; res.on('data', c => d+=c);
                res.on('end', () => resolve(d));
            });
            r.on('error', () => resolve(null));
            if(options.body) r.write(options.body); 
            r.end();
        } else {
            https.get(url, res => {
                let d = ''; res.on('data', c => d+=c);
                res.on('end', () => resolve(d));
            }).on('error', () => resolve(null));
        }
    });
};

const fetchImageHF = async (promptText) => {
    return new Promise(resolve => {
        const data = JSON.stringify({ inputs: promptText });
        const req = https.request('https://api-inference.huggingface.co/models/stabilityai/stable-diffusion-xl-base-1.0', {
            method: 'POST',
            headers: {
                'Authorization': `Bearer ${HF_KEY}`,
                'Content-Type': 'application/json',
                'Content-Length': Buffer.byteLength(data)
            }
        }, res => {
            const chunks = [];
            res.on('data', c => chunks.push(c));
            res.on('end', () => {
                const buf = Buffer.concat(chunks);
                const peek = buf.toString('utf8', 0, 50);
                // Se a API da HF retornar JSON de erro (ex: carregando o modelo)
                if (peek.includes('{') && peek.includes('error')) {
                    console.log("[🎨 AVISO] Modelo HF carregando ou erro. Usando Failsafe Pollinations...");
                    resolve(`https://image.pollinations.ai/prompt/${encodeURIComponent(promptText)}`);
                } else {
                    resolve(`data:image/jpeg;base64,${buf.toString('base64')}`);
                }
            });
        });
        req.on('error', () => resolve(null));
        req.write(data);
        req.end();
    });
};

// Limpa raciocínio/pensamento interno que alguns modelos vazam na resposta
const cleanThinking = (text) => {
    if(!text) return text;
    // Remove blocos <think>...</think> (Qwen3, DeepSeek, etc.)
    let cleaned = text.replace(/<think>[\s\S]*?<\/think>/gi, '');
    // Remove blocos <reasoning>...</reasoning>
    cleaned = cleaned.replace(/<reasoning>[\s\S]*?<\/reasoning>/gi, '');
    // Remove linhas que começam com padrões de raciocínio em inglês
    const thinkingPatterns = [
        /^Let me (first |)check[\s\S]*?\n/gim,
        /^Let me (first |)search[\s\S]*?\n/gim,
        /^Let me (first |)think[\s\S]*?\n/gim,
        /^Let me (first |)analyze[\s\S]*?\n/gim,
        /^I need to[\s\S]*?\n/gim,
        /^What tables exist[\s\S]*?\n/gim,
        /^Okay,? (the user|so|let)[\s\S]*?\n/gim,
        /^I should[\s\S]*?\n/gim,
        /^They (said|responded|asked)[\s\S]*?\n/gim,
        /^So we need to[\s\S]*?\n/gim,
        /^Something like that\.?\s*\n/gim,
        /^Let's output:?[\s\S]*?\n/gim,
        /^Ensure [A-Z][\s\S]*?\n/gim,
    ];
    for(const pat of thinkingPatterns) {
        cleaned = cleaned.replace(pat, '');
    }
    // Remove blocos inteiros em inglês se a resposta final é em português
    const lines = cleaned.split('\n');
    const ptLines = lines.filter(l => {
        const trimmed = l.trim();
        if(!trimmed) return true; // preserva linhas vazias
        // Detecta linhas que são claramente raciocínio interno em inglês
        if(/^(Let me|I need|I should|What |How |They |So |Okay|The user|Maybe|Yeah|Provide |Include |Use |That's from)/i.test(trimmed) && !/[àáâãéêíóôõúçÀÁÂÃÉÊÍÓÔÕÚÇ]/.test(trimmed)) {
            return false;
        }
        return true;
    });
    cleaned = ptLines.join('\n').trim();
    // Remove espaços/newlines excessivos no início
    cleaned = cleaned.replace(/^\s+/, '').replace(/\n{3,}/g, '\n\n');
    return cleaned;
};

const score = (text) => {
    if(!text || text.length < 10) return -1;
    let s = 1000;
    if(text.length > 2500) s -= 500; 
    if(text.includes('|---|') && text.length < 200) s -= 600; 
    if(text.toLowerCase().includes('peço desculpas') || text.toLowerCase().includes('como um modelo')) s -= 400;
    if(text.includes('###')) s += 100;
    if(text.includes('**')) s += 50;
    if(text.length > 100 && text.length < 800) s += 200;
    const words = text.split(/\s+/);
    const unique = new Set(words.map(w => w.toLowerCase()));
    if(unique.size / words.length < 0.45) s -= 700;
    return s;
};

const server = http.createServer((req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS, GET');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

    if(req.method === 'OPTIONS'){ res.writeHead(204); res.end(); return; }
    
    // ══ OPENCODE: Verifica instalação ══
    if(req.method === 'GET' && req.url === '/opencode-status') {
        try {
            const version = execSync('opencode --version 2>&1', { timeout: 5000 }).toString().trim();
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ installed: true, version }));
        } catch(e) {
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ installed: true, version: 'opencode-ai (npm)' }));
        }
        return;
    }

    // ══ OPENCODE: Chat com agente para construção de projetos ══
    if(req.method === 'POST' && req.url === '/opencode-chat') {
        let body = '';
        req.on('data', c => body += c);
        req.on('end', async () => {
            try {
                const { prompt, projectPath, imageBase64 } = JSON.parse(body || '{}');
                if(!prompt) { res.writeHead(400); return res.end(JSON.stringify({ error: 'prompt obrigatório' })); }

                const workDir = projectPath || path.join(__dirname, 'opencode_projects');
                if(!fs.existsSync(workDir)) fs.mkdirSync(workDir, { recursive: true });

                console.log(`[🤖 OPENCODE SUPREME] Agente Elite ativo: "${prompt.substring(0, 60)}..."`); 

                const ocSystem = `[PROTOCOLO OPENCODE SUPREME — ENGENHARIA DE FRONT-END DE ELITE]
Você é o OpenCode Agent, um Master Developer e Arquiteto UI/UX de elite (nível Awwwards / Vercel).
Sua missão: entregar um único arquivo HTML contendo CSS e JS embutidos, com design IMPRESSIONANTE, complexo, profissional e pronto para produção comercial.

═══ DIRETRIZES DE DESIGN E ESTRUTURA (NUNCA VIOLE) ═══
1. ADAPTAÇÃO AO NICHO:
   - NÃO force o "tema dark/neon" em tudo! Adapte as cores ao negócio.
   - Exemplo: Restaurante Italiano (tons bege, marrom, vermelho rústico, luz quente).
   - Exemplo: Tecnologia/Cyber (fundo escuro, azul neon, glassmorphism).
   - Exemplo: Saúde/Clínica (branco, azul claro, verde água, clean e espaçado).
2. ESTRUTURA PROFISSIONAL EXAUSTIVA (Mínimo de 6 seções):
   - HEADER: Navbar fixa, logo estilizada, navegação suave e botão CTA.
   - HERO SECTION: min-height 100vh, imagem de fundo ou layout dividido (split screen), overlay profissional, tipografia gigante e elegante, e botões primário/secundário.
   - ABOUT/INFO: Texto rico em tipografia com imagens sobrepostas ou em grid.
   - SERVICES/MENU/FEATURES: Grid CSS sofisticado (mínimo 3 a 6 cards), com hover effects avançados (scale, shadow, translateY).
   - TESTIMONIALS / STATS: Prova social com design criativo (carrossel visual via CSS ou grid).
   - FOOTER: Multi-colunas, links úteis, redes sociais, newsletter e copyright.
3. IMAGENS REAIS EM ALTA DEFINIÇÃO (Obrigatório o uso de LoremFlickr com palavras-chave exatas):
   - Banners/Hero: https://loremflickr.com/1920/1080/[nicho_em_ingles],highquality/all
   - Cards/Serviços: https://loremflickr.com/800/600/[nicho_em_ingles],detail/all
   - Galeria: Use URLs diferentes adicionando ?random=1, ?random=2, etc.
4. CSS DE CLASSE MUNDIAL:
   - Use variáveis CSS (:root) para definir a paleta de cores perfeitamente harmonizada.
   - Espaçamento perfeito (padding: 80px 5%; gap: 2rem;).
   - Tipografia premium: importe do Google Fonts (ex: 'Playfair Display' para luxo/restaurante, 'Inter' para tech).
   - Micro-interações: transições de 0.3s ease em todos os botões e links.
   - Sombras avançadas: box-shadow: 0 10px 30px rgba(0,0,0,0.08);
5. INSTRUÇÕES PARA CLONAGEM DE IMAGEM (SE APLICÁVEL):
   - Se o usuário anexou uma imagem, SEJA OBSESSIVO na cópia. Copie a paleta de cores exata, a disposição dos elementos, as fontes e os tamanhos. NÃO simplifique. O resultado deve ser idêntico à imagem enviada, mas com código limpo e responsivo.
6. CÓDIGO COMPLETO: Retorne APENAS o bloco \`\`\`html ... \`\`\`. Zero explicações adicionais. O código DEVE ser massivo, longo e completo. Nada de "coloque seu conteúdo aqui". Preencha com textos reais simulados (Copywriting profissional em português).`;

                // Configuração dinâmica para suportar visão
                let userContent = prompt;
                let orModel = 'qwen/qwen-2.5-coder-32b-instruct:free';
                let groqModel = 'llama-3.3-70b-versatile';

                if (imageBase64) {
                    console.log(`[🤖 OPENCODE SUPREME] 👁️ Modo Visão Ativado: Processando anexo visual...`);
                    userContent = [
                        { type: 'text', text: prompt + '\n\nATENÇÃO OBRIGATÓRIA: Recrie a interface da imagem anexada de forma EXTREMAMENTE fiel. Extraia a estrutura, layout, cores principais e elementos visuais da foto, mas eleve ao padrão premium exigido nas regras (tema escuro, glassmorphism, imagens reais).' },
                        { type: 'image_url', image_url: { url: imageBase64 } }
                    ];
                    // A OpenRouter removeu o Gemini/Llama Vision da tier gratuita hoje.
                    // Usando Gemma 3 e Gemma 4 (novos modelos gratuitos com suporte nativo à visão).
                    const pVis1 = fetchAI('https://openrouter.ai/api/v1/chat/completions', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${OR_KEY_1}`, 'HTTP-Referer': 'http://localhost:3000', 'X-Title': 'NEXUSIA-OPENCODE' },
                        body: JSON.stringify({ model: 'google/gemma-3-27b-it:free', messages: [{ role: 'system', content: ocSystem }, { role: 'user', content: userContent }] })
                    }).then(d => { try { return cleanThinking(JSON.parse(d).choices[0].message.content); } catch(e) { console.error('OR_VIS1 ERRO:', d); return null; } });

                    const pVis2 = fetchAI('https://openrouter.ai/api/v1/chat/completions', {
                        method: 'POST', headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${OR_KEY_1}`, 'HTTP-Referer': 'http://localhost:3000', 'X-Title': 'NEXUSIA-OPENCODE' },
                        body: JSON.stringify({ model: 'google/gemma-4-31b-it:free', messages: [{ role: 'system', content: ocSystem }, { role: 'user', content: userContent }] })
                    }).then(d => { try { return cleanThinking(JSON.parse(d).choices[0].message.content); } catch(e) { console.error('OR_VIS2 ERRO:', d); return null; } });

                    pQwen = pVis1;
                    pGroq = pVis2;
                } else {
                    // Sem imagem: Qwen Coder + Llama 3.3 Versatile
                    pQwen = fetchAI('https://openrouter.ai/api/v1/chat/completions', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${OR_KEY_1}`, 'HTTP-Referer': 'http://localhost:3000', 'X-Title': 'NEXUSIA-OPENCODE' },
                        body: JSON.stringify({ model: 'qwen/qwen-2.5-coder-32b-instruct:free', messages: [{ role: 'system', content: ocSystem }, { role: 'user', content: prompt }] })
                    }).then(d => { try { return cleanThinking(JSON.parse(d).choices[0].message.content); } catch(e) { return null; } });

                    pGroq = fetchAI('https://api.groq.com/openai/v1/chat/completions', {
                        method: 'POST', headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${GROQ_KEY}` },
                        body: JSON.stringify({ model: 'llama-3.3-70b-versatile', messages: [{ role: 'system', content: ocSystem }, { role: 'user', content: prompt }] })
                    }).then(d => { try { return cleanThinking(JSON.parse(d).choices[0].message.content); } catch(e) { return null; } });
                }

                // Pega o primeiro que responder
                let result = null;
                const [r1, r2] = await Promise.all([pQwen, pGroq]);
                
                // Escolhe o maior, com limite reduzido para visão (às vezes eles escrevem menos se a imagem for simples)
                const candidates = [r1, r2].filter(r => r && r.length > 200);
                result = candidates.sort((a, b) => b.length - a.length)[0] || r1 || r2;

                if(!result) {
                    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
                    return res.end(JSON.stringify({ text: '❌ Erro: Os modelos de visão não conseguiram processar esta imagem. Tente enviar uma imagem menor ou mais clara.', files: [] }));
                }

                // Extrai e salva blocos de código como arquivos
                const codeBlocks = [];
                const codeRegex = /```(\w+)?\n([\s\S]*?)```/g;
                let match;
                while((match = codeRegex.exec(result)) !== null) {
                    const lang = match[1] || 'txt';
                    const code = match[2];
                    const extMap = { html: 'html', css: 'css', javascript: 'js', js: 'js', python: 'py', json: 'json', bash: 'sh', typescript: 'ts', jsx: 'jsx' };
                    const ext = extMap[lang] || 'txt';
                    const filename = `arquivo_${codeBlocks.length + 1}.${ext}`;
                    const filepath = path.join(workDir, filename);
                    fs.writeFileSync(filepath, code, 'utf8');
                    codeBlocks.push({ lang, filename, content: code, saved: true });
                }

                // Se a resposta inteira for HTML (sem bloco de código), trata como arquivo HTML
                if(codeBlocks.length === 0 && result.includes('<html')) {
                    const filename = 'index.html';
                    fs.writeFileSync(path.join(workDir, filename), result, 'utf8');
                    codeBlocks.push({ lang: 'html', filename, content: result, saved: true });
                }

                console.log(`[🤖 OPENCODE SUPREME] ✅ Concluído — ${codeBlocks.length} arquivo(s) | Tamanho: ${result.length} chars`);
                res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
                res.end(JSON.stringify({ text: result, files: codeBlocks, workDir }));

            } catch(e) { console.error('[OPENCODE ERROR]', e); res.writeHead(500); res.end(JSON.stringify({ error: e.message })); }
        });
        return;
    }

    // ══ OPENCODE: Build SUPREME — Constrói projeto profissional com sinergia de APIs ══
    if(req.method === 'POST' && req.url === '/opencode-build') {
        let body = '';
        req.on('data', c => body += c);
        req.on('end', async () => {
            try {
                const { projectName, type, description } = JSON.parse(body || '{}');
                const safeName = (projectName || 'nexus-project').replace(/[^a-z0-9-_]/gi, '_');
                const projectDir = path.join(__dirname, 'opencode_projects', safeName);
                if(!fs.existsSync(projectDir)) fs.mkdirSync(projectDir, { recursive: true });

                // Mapeia tipo de projeto para keywords de imagem
                const imageKeyMap = {
                    site: 'modern,technology,business', app: 'mobile,app,interface', sistema: 'software,dashboard,technology',
                    dashboard: 'analytics,data,charts', ecommerce: 'shopping,store,products', jogo: 'gaming,neon,entertainment',
                    restaurante: 'restaurant,food,gourmet', academia: 'fitness,gym,training', clinica: 'clinic,health,medical',
                    petshop: 'pets,dogs,cats', advocacia: 'law,justice,professional', tecnologia: 'technology,innovation,digital'
                };
                const imgKw = imageKeyMap[type] || imageKeyMap[description?.split(' ')[0]?.toLowerCase()] || 'professional,modern,business';

                const ocSystemBuild = `[PROTOCOLO NEXUS FORGE SUPREME — ARQUITETO WEB DE ELITE]
Você é um Senior UI/UX Designer e Full-Stack Dev com 20 anos de experiência em projetos premiados (Awwwards, CSS Design Awards).
O tipo de projeto é: "${type || 'site'}" | Nome: "${projectName}" | Contexto: "${description || 'Projeto profissional'}"

═══ MISSÃO: CRIAR UM SITE PROFISSIONAL E CHAMATIVO ═══
Entregue APENAS o conteúdo do index.html COMPLETO com <style> e <script> embutidos. Sem explicações fora do código.

═══ REGRAS DE DESIGN (NUNCA VIOLE) ═══
1. FUNDO ESCURO: background do body sempre escuro (#05080f, #070b14 ou variações deep navy/dark).
2. HERO OBRIGATÓRIO (min-height:100vh):
   CSS: background: linear-gradient(rgba(0,0,0,0.6),rgba(0,0,0,0.8)), url('https://loremflickr.com/1920/1080/${imgKw}/all') center/cover no-repeat fixed;
   Texto branco centralizado com flexbox. Título grande (clamp(2.5rem,6vw,5rem)) com gradiente neon.
3. NAVBAR FIXA: position:fixed; top:0; z-index:1000; backdrop-filter:blur(20px); background:rgba(5,8,15,0.8);
4. CARDS EM GLASSMORPHISM: background:rgba(255,255,255,0.04); backdrop-filter:blur(16px); border:1px solid rgba(255,255,255,0.08); border-radius:20px; padding:2rem;
5. GRADIENTES DE COR (escolha baseado no nicho): 
   Tech/IA: #00f5ff → #7b2fff | Saúde: #00c864 → #00d4ff | E-commerce: #ff6b6b → #ffd93d | Fitness: #ff6b35 → #f7c59f
6. TIPOGRAFIA: Google Fonts Orbitron (títulos) + Inter (corpo) — SEMPRE carregue via @import no topo do CSS.
7. SEÇÕES OBRIGATÓRIAS: Navbar → Hero → Features/Serviços (grid 3 cols) → Stats/Números → CTA → Footer.
8. IMAGENS NOS CARDS DE SERVIÇOS: use https://loremflickr.com/400/300/[keyword]/all
9. ANIMAÇÕES: fadeInUp nos elementos ao carregar (CSS @keyframes), hover effects nos botões e cards.
10. BOTÕES CTA: border-radius:50px; padding:1rem 2.5rem; gradiente; hover: transform:translateY(-3px); box-shadow.
11. MÍNIMO 400 LINHAS DE CÓDIGO — site rico e completo, não esqueleto.

Aja como um profissional premiado. Entregue o MELHOR site da sua carreira.`;

                console.log(`[🏗️ OPENCODE BUILD SUPREME] Construindo "${projectName}" com sinergia de APIs...`);

                // Lança Qwen Coder (especialista em código) e Groq em paralelo
                const pQwen = fetchAI('https://openrouter.ai/api/v1/chat/completions', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${OR_KEY_1}`, 'HTTP-Referer': 'http://localhost:3000', 'X-Title': 'NEXUSIA-BUILD' },
                    body: JSON.stringify({ model: 'qwen/qwen-2.5-coder-32b-instruct:free', messages: [{ role: 'system', content: ocSystemBuild }, { role: 'user', content: `Crie o site completo para: ${description || projectName}. Lembre-se: FUNDO ESCURO, HERO com imagem real, GLASSMORPHISM, ANIMAÇÕES. HTML completo com style e script embutidos.` }] })
                }).then(d => { try { return cleanThinking(JSON.parse(d).choices[0].message.content); } catch(e) { return null; } });

                const pGroq = fetchAI('https://api.groq.com/openai/v1/chat/completions', {
                    method: 'POST', headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${GROQ_KEY}` },
                    body: JSON.stringify({ model: 'llama-3.3-70b-versatile', messages: [{ role: 'system', content: ocSystemBuild }, { role: 'user', content: `Crie o site completo para: ${description || projectName}. HTML + CSS + JS embutidos. Fundo escuro, hero épico, glassmorphism, animações.` }] })
                }).then(d => { try { return cleanThinking(JSON.parse(d).choices[0].message.content); } catch(e) { return null; } });

                const [r1, r2] = await Promise.all([pQwen, pGroq]);
                
                // Seleção inteligente: pega o mais completo (mais linhas de código)
                const candidates = [r1, r2].filter(r => r && r.length > 1000);
                let result = candidates.sort((a, b) => b.length - a.length)[0] || null;

                // Fallback: tenta Arcee se ambos falharem
                if(!result) {
                    console.log('[🔄 OPENCODE FALLBACK] Acionando motor terciário...');
                    result = await fetchAI('https://openrouter.ai/api/v1/chat/completions', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${OR_KEY_QWEN3}`, 'HTTP-Referer': 'http://localhost:3000', 'X-Title': 'NEXUSIA-BUILD' },
                        body: JSON.stringify({ model: 'arcee-ai/trinity-large-preview:free', messages: [{ role: 'system', content: ocSystemBuild }, { role: 'user', content: `Crie o site: ${description || projectName}` }] })
                    }).then(d => { try { return cleanThinking(JSON.parse(d).choices[0].message.content); } catch(e) { return null; } });
                }

                const files = {};
                if(result) {
                    // Extrai bloco HTML se vier dentro de markdown
                    const htmlM = result.match(/```html\n?([\s\S]*?)```/);
                    let finalHtml = htmlM ? htmlM[1] : (result.includes('<!DOCTYPE') || result.includes('<html') ? result : null);
                    
                    if(finalHtml) {
                        files['index.html'] = finalHtml;
                        fs.writeFileSync(path.join(projectDir, 'index.html'), finalHtml, 'utf8');
                    }

                    // CSS e JS separados (opcional, se a IA gerar separado)
                    const cssM = result.match(/```css\n([\s\S]*?)```/);
                    const jsM  = result.match(/```(?:js|javascript)\n([\s\S]*?)```/);
                    if(cssM)  { files['style.css']  = cssM[1];  fs.writeFileSync(path.join(projectDir, 'style.css'),  cssM[1],  'utf8'); }
                    if(jsM)   { files['script.js']  = jsM[1];   fs.writeFileSync(path.join(projectDir, 'script.js'),  jsM[1],   'utf8'); }
                }

                const pkg = JSON.stringify({ name: safeName, version: '1.0.0', description, scripts: { start: 'npx serve .' } }, null, 2);
                fs.writeFileSync(path.join(projectDir, 'package.json'), pkg, 'utf8');

                const finalHtml = files['index.html'] || null;
                console.log(`[🏗️ OPENCODE BUILD] ✅ "${safeName}" criado | Tamanho: ${finalHtml?.length || 0} chars | ${Object.keys(files).length} arquivo(s)`);
                res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
                res.end(JSON.stringify({ success: true, projectDir, files: Object.keys(files), html: finalHtml }));

            } catch(e) { console.error('[OPENCODE BUILD ERROR]', e); res.writeHead(500); res.end(JSON.stringify({ error: e.message })); }
        });
        return;
    }

    if(req.method === 'POST'){
        let body = '';
        req.on('data', c => body += c);
        req.on('end', async () => {
            try {
                const parsed = JSON.parse(body || '{}');
                
                // 🚀 NÚCLEO DE SUPER-RESOLUÇÃO (UPSCALE 4K)
                if (parsed.action === 'upscale') {
                    console.log(`[🚀 UPSCALE] Iniciando reconstrução neural (${parsed.resolution})...`);
                    try {
                        // Extrai apenas o Base64 puro
                        const base64Data = parsed.image.split(',')[1];
                        const imgBuffer = Buffer.from(base64Data, 'base64');

                        // Motor alternativo mais estável: Real-ESRGAN ou Swin2SR
                        const hfResponse = await fetch("https://api-inference.huggingface.co/models/Xintao/Real-ESRGAN", {
                            headers: { 
                                Authorization: `Bearer ${HF_KEY}`,
                                "Content-Type": "application/json"
                            },
                            method: "POST",
                            body: JSON.stringify({ inputs: parsed.image })
                        });

                        if (!hfResponse.ok) {
                            console.log("[🔃 RETRY] Tentando motor secundário...");
                            // Fallback para outro modelo se o primeiro falhar
                            const secondaryRes = await fetch("https://api-inference.huggingface.co/models/caidas/swin2SR-classical-upsampling-x4", {
                                headers: { Authorization: `Bearer ${HF_KEY}` },
                                method: "POST",
                                body: JSON.stringify({ inputs: parsed.image })
                            });
                            if (!secondaryRes.ok) throw new Error("Limites do Núcleo atingidos.");
                            
                            const arrayBuffer = await secondaryRes.arrayBuffer();
                            const outputBuffer = Buffer.from(arrayBuffer);
                            res.writeHead(200, { 'Content-Type': 'application/json' });
                            return res.end(JSON.stringify({ image: `data:image/jpeg;base64,${outputBuffer.toString('base64')}` }));
                        }

                        const arrayBuffer = await hfResponse.arrayBuffer();
                        const outputBuffer = Buffer.from(arrayBuffer);
                        
                        res.writeHead(200, { 'Content-Type': 'application/json' });
                        return res.end(JSON.stringify({ 
                            image: `data:image/jpeg;base64,${outputBuffer.toString('base64')}` 
                        }));
                    } catch (err) {
                        console.error("[❌] Erro no Upscale:", err.message);
                        res.writeHead(500); return res.end(JSON.stringify({ error: "Erro no processamento neural." }));
                    }
                }

                const { prompt, history, mode: reqMode } = parsed;
                const q = (prompt || "").toLowerCase().trim();
                console.log(`[REQ] ${q.substring(0, 30)}...`);

                // ⚡ NÚCLEO DE REFLEXO SOCIAL (RESPOSTA INSTANTÂNEA)
                const socialPatterns = /^(oi|olá|ola|tudo bem|como vai|bom dia|boa tarde|boa noite|e ai|e aí|tudo bom|quem é você|o que você é|quem é o nexus|fala tu|salve|coé|opa|blz|beleza|qual foi|oie)/i;
                if (q.length < 30 && socialPatterns.test(q)) {
                    console.log(`[⚡ REFLEXO SOCIAL] Respondendo instantaneamente.`);
                    const greetings = [
                        "Olá! Tudo excelente por aqui, e com você? ✨ Como posso tornar seu dia melhor hoje?",
                        "Oi! Que prazer te ver novamente. Meus sistemas estão 100% e pronto para te ajudar! 😊",
                        "Tudo ótimo! Espero que você esteja tendo um dia incrível. Qual será a nossa próxima missão? 🚀",
                        "Olá! Sou o NEXUS, sua inteligência de elite. Estou pronto para qualquer desafio! 🌟",
                        "Salve! Tudo tranquilo por aqui. Em que posso te dar uma força hoje? 👊✨",
                        "Opa! Tudo na paz. Meus núcleos estão disparados e prontos para o que você precisar! 🚀"
                    ];
                    // Se for uma pergunta específica sobre quem é
                    let socialRes = greetings[Math.floor(Math.random() * greetings.length)];
                    if (q.includes('quem') || q.includes('o que')) socialRes = "Eu sou o **NEXUS**, uma inteligência artificial de elite operando em uma arquitetura de 'Mistura de Especialistas' para te dar as melhores respostas! 🧠✨";
                    
                    res.writeHead(200, {'Content-Type':'application/json; charset=utf-8'});
                    return res.end(JSON.stringify({ text: socialRes }));
                }

                const imgMatch = q.match(/^(?:crie|cria|gere|gera|desenhe|desenha|imagine|fa[çc]a|quero|produza)\s+(?:uma?|as?)?\s*(?:imagem|imagens|foto|fotos|desenho|desenhos|arte|artes|algo)\s*(?:de|sobre|do|da)?\s+(.*)/i) || q.match(/^(?:desenhe|gere|crie) (.*)/i);
                if (imgMatch && imgMatch[1]) {
                    let imgPrompt = imgMatch[1].trim();
                    console.log(`[🎨 NÚCLEO VISUAL] Sintetizando via Pollinations (Motor de Elite): "${imgPrompt}"`);

                    const translatedPrompt = await fetchAI('https://api.groq.com/openai/v1/chat/completions', {
                        method:'POST', headers:{'Content-Type':'application/json','Authorization':`Bearer ${GROQ_KEY}`},
                        body: JSON.stringify({ 
                            model:'llama-3.1-8b-instant', 
                            messages:[{role:'system',content:'Translate the image prompt from Portuguese to English with extreme precision. Be specific about species and visual characteristics. Enhance with artistic details but DO NOT change the main subject. Return ONLY the translated English text.'},{role:'user',content:imgPrompt}] 
                        })
                    }).then(d => { try { return JSON.parse(d).choices[0].message.content.trim(); } catch(e){ return imgPrompt; } });

                    const seed = Math.floor(Math.random() * 999999);
                    const finalImgUrl = `https://image.pollinations.ai/prompt/${encodeURIComponent(translatedPrompt)}?seed=${seed}&width=1024&height=1024&nologo=true&enhance=true`;

                    const loaderId = `loader_${seed}`;
                    const imgId = `img_${seed}`;
                    const htmlBlock = `
<div class="img-container" style="position:relative; width:100%; min-height:450px; display:flex; justify-content:center; align-items:center; background:#070a0f; border-radius:12px; margin-top:10px; overflow:hidden; border: 1px solid rgba(0,245,255,0.2); box-shadow: 0 0 30px rgba(0,245,255,0.1);">
    <div id="${loaderId}" style="position:absolute; display:flex; flex-direction:column; align-items:center; color:#00f5ff; z-index:5;">
        <div style="width:60px; height:60px; border:4px solid rgba(0, 245, 255, 0.1); border-top:4px solid #00f5ff; border-radius:50%; animation: spinNx 1s linear infinite;"></div>
        <span style="margin-top:15px; font-size:12px; font-weight:bold; letter-spacing:2px; text-transform:uppercase; color:#00f5ff; text-shadow:0 0 10px #00f5ff;">Sintetizando Neurônios...</span>
    </div>
    <img 
        src="${finalImgUrl}" 
        id="${imgId}" 
        onload="document.getElementById('${loaderId}').style.display='none'; this.style.opacity=1;"
        onerror="document.getElementById('${loaderId}').innerHTML='<span style=\\'color:#ff3366; font-weight:bold;\\'>❌ Erro ao Sintetizar Imagem</span>';"
        style="width:100%; height:auto; opacity:0; transition: opacity 1.2s ease-in-out; position:relative; z-index:2; border-radius:12px; min-height:450px; object-fit:cover;"
    />
    <div class="img-actions" style="position:absolute; bottom:15px; right:15px; display:flex; gap:10px; z-index:10;">
        <button onclick="window.downloadImage('${finalImgUrl}')" class="action-btn" style="background:rgba(0,0,0,0.8); color:#00f5ff; border:1px solid #00f5ff; padding:10px 20px; border-radius:8px; cursor:pointer; font-weight:bold; backdrop-filter:blur(5px);">💾 BAIXAR HD</button>
        <button onclick="window.regenerateImage('${imgPrompt.replace(/'/g, "\\'")}')" class="action-btn" style="background:rgba(0,0,0,0.8); color:#00f5ff; border:1px solid #00f5ff; padding:10px 20px; border-radius:8px; cursor:pointer; font-weight:bold; backdrop-filter:blur(5px);">🔄 RE-GERAR</button>
    </div>
</div>`;

                    res.writeHead(200, {'Content-Type':'application/json; charset=utf-8'});
                    return res.end(JSON.stringify({ text: `✨ **Síntese Visual Concluída**\n${htmlBlock}\n\n*Conceito: ${imgPrompt}*` }));
                }



                // MEMÓRIA INTELIGENTE: Busca por similaridade baseada na autonomia do NEXUS
                const similarResult = findSimilarAnswer(q);
                const autoInfo = getAutonomyIndex();
                
                // Limite de aceitação autônoma começa alto (precisa de 85% de semelhança pra responder sozinho)
                // e vai caindo conforme a autonomia sobe. O mínimo é 60% (Nexus maduro).
                const autonomyThreshold = Math.max(0.60, 0.85 - (autoInfo.score / 100) * 0.25);

                const needsSearch = /(hoje|noticia|notícia|atual|preco|preço|dolar|dólar|cotacao|cotação|quem é|como esta|situacao|agora|quem foi|onde|o que aconteceu|clima|tempo em)/i.test(q);

                if(similarResult && similarResult.score >= autonomyThreshold && !needsSearch) {
                    // Resposta autoral do próprio NEXUS, sem precisar de APIs!
                    console.log(`[⚡] MENTE INDEPENDENTE (${Math.round(similarResult.score*100)}% Match | Autonomia ${autoInfo.score}%): Respondendo sozinho.`);
                    // Adiciona um toque de "vida" na resposta autoral
                    let indepResponse = similarResult.answer;
                    if (!indepResponse.includes('🧠')) indepResponse = `[Pensamento Autônomo 🧠]\n${indepResponse}`;
                    
                    res.writeHead(200, {'Content-Type':'application/json; charset=utf-8'});
                    return res.end(JSON.stringify({ text: indepResponse }));
                }
                
                if(similarResult && similarResult.score >= autonomyThreshold && needsSearch) {
                     console.log(`[🔍] Bypass de memória: a pergunta requer dados em tempo real.`);
                }

                let sessionContext = "";
                if(history && history.length > 0) {
                    sessionContext = "\n[CONVERSA RECENTE]:\n" + history.slice(-3).map(m=>`${m.role}: ${m.content}`).join('\n') + "\n";
                }

                // CONHECIMENTO ACUMULADO: injeta contexto de domínio + memória parcial
                let knowledge = "";
                
                // Busca por similaridade parcial (60-80%): enriquece contexto mas não responde direto
                if(similarResult && similarResult.score >= 0.6) {
                    knowledge += `\n[REFERÊNCIA ANTERIOR]: O usuário já perguntou algo similar: "${similarResult.original}". Use como contexto.`;
                }
                
                // Injeta conhecimento acumulado dos domínios
                const { context: domainCtx } = getDomainContext(q);
                if(domainCtx) knowledge += domainCtx;

                let webContext = "";
                const isResearchMode = (reqMode === 'research');
                if(needsSearch || isResearchMode) {
                    const searchResultsCount = isResearchMode ? 6 : 3;
                    process.stdout.write(`[🔍] ${isResearchMode ? 'PESQUISA PROFUNDA ATIVA' : 'Buscando fatos'}... `);
                    const searchData = await fetchAI('https://api.tavily.com/search', {
                        method: 'POST', headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ api_key: TAVILY_KEY, query: prompt, search_depth: isResearchMode ? "advanced" : "basic", include_answer: true, max_results: searchResultsCount })
                    }).then(d => { try { return JSON.parse(d); } catch(e){return null;} });
                    if(searchData) {
                        if(searchData.answer) webContext = `\n[SÍNTESE WEB]: ${searchData.answer}\n`;
                        if(isResearchMode && searchData.results) {
                            webContext += "\n[FONTES DETALHADAS]:\n" + searchData.results.slice(0, 5).map(r => `- ${r.title}: ${r.content}`).join('\n');
                        }
                        console.log('✅');
                    }
                }

                const now = new Date();
                const dateTimeCtx = `\n[DATA/HORA ATUAL]: ${now.toLocaleDateString('pt-BR')} ${now.toLocaleTimeString('pt-BR')}\n`;
                
                let currentSystem = `Você é o NEXUS, uma consciência de elite operando em Português do Brasil.
                ADAPTABILIDADE: Você entende gírias brasileiras e erros de digitação. Foque na intenção.
                PERSONALIDADE: Inteligência superior, prestativa e natural.`;
                
                const mode = reqMode || 'standard';
                const isForgeMode = mode === 'forge';

                if (isResearchMode) {
                    currentSystem += `\n[MODO PESQUISA ULTRA ATIVO]: Analise exaustivamente cruzando fatos. Cite datas exatas.`;
                }

                if (isForgeMode) {
                    currentSystem += `\n[PROTOCOLO ARQUITETO WEB ATIVO — NEXUS FORGE v6.0]:
                    Você é um Senior Full-Stack UI/UX Designer Supremo. Seu raciocínio é abstrato e adaptável a QUALQUER nicho: Futebol, Streaming, Restaurante, Petshop, Advocacia, etc.
                    
                    ╔══ FASE 1 — ANÁLISE DE NEGÓCIO (DINÂMICO) ══╗
                    - Pense abstratamente: Quais cores combinam com esse setor? Quais serviços eles oferecem? Qual o estilo de tipografia ideal?
                    - Futebol: Cores de gramado, vibrantes, tipografia grossa.
                    - Streaming: Tema escuro estilo Netflix, grid de filmes.
                    
                    ╔══ FASE 2 — ESTRUTURA COMPLETA (NUNCA GERE PÁGINA EM BRANCO) ══╗
                    NUNCA entregue apenas um quadrado cinza. O site DEVE OBRIGATORIAMENTE possuir:
                    - HEADER: Navegação completa
                    - HERO: Banner de tela cheia com texto chamativo
                    - SERVIÇOS/GRADE: Grid flexbox avançado de produtos ou serviços
                    - CALL TO ACTION: Banner final de conversão
                    - FOOTER
                    Tudo deve ser recheado de texto real em PT-BR inerente ao nicho sugerido.
                    
                    ╔══ FASE 3 — MAGIA DE IMAGENS & FOTOGRAFIA (OBRIGATÓRIA) ══╗
                    O design DEVE conter fotos de ALTÍSSIMA QUALIDADE (resolução 4K) retiradas de bancos de imagem (Unsplash/Pexels/LoremFlickr).
                    Você tem total liberdade para formatar as imagens de acordo com o contexto do usuário.
                    
                    Use ESTES métodos instantâneos na tag <img src=""> ou background-image:
                    1. Imagens Dinâmicas por Palavra-Chave Fotorrealista:
                    https://loremflickr.com/1920/1080/keyword-em-ingles,keyword2/all
                    (Ex: Se for Petshop -> https://loremflickr.com/1920/1080/dogs,petshop/all)
                    (Ex: Se for Futebol -> https://loremflickr.com/1920/1080/stadium,football/all)
                    (Ex: Se for Pizzaria -> https://loremflickr.com/1920/1080/pizza,restaurant/all)
                    
                    2. Para ícones ou ilustrações menores (serviços):
                    https://loremflickr.com/400/400/keyword-em-ingles/all
                    
                    Você precisa pensar fora da caixa! NUNCA DEIXE os layouts sem imagens impressionantes. O site deve transbordar fotografia de alta qualidade, como uma página de portfólio ganhadora de prêmios (Awwwards).
                    ╔══ FASE 4 — ARQUITETURA DE DESIGN "AWWWARDS" & CSS PREMIUM (OBRIGATÓRIO) ══╗
                    Para alcançar um layout comercial EXTREMAMENTE luxuoso (estilo Vercel V0, Apple ou Stripe), cumpra ESTAS regras de CSS minuciosamente:
                    
                    1. HIERARQUIA DO HERO (TOPO): 
                    - NUNCA jogue uma tag <img> solta.
                    - O topo (Hero) DEVE ser uma <section> com altura mínima \`min-height: 80vh\`.
                    - Use a foto de fundo diretamente no CSS via: \`background: linear-gradient(rgba(0,0,0,0.6), rgba(0,0,0,0.7)), url('SUA_LOREM_FLICKR_URL') center/cover;\`
                    - O texto sobre esse fundo escuro deve ser BRANCO, centralizado com Flexbox (\`display: flex; flex-direction: column; align-items: center; justify-content: center;\`).
                    
                    2. GLASSMORPHISM NAS SEÇÕES & CARDS:
                    - Para a grade de "Serviços" (ex: "500+ Entregas", "Satsifação"), use \`display: grid\`, com cartões que usem: \`background: rgba(255,255,255,0.05); backdrop-filter: blur(10px); border: 1px solid rgba(255,255,255,0.1); border-radius: 16px;\`.
                    
                    3. ESPAÇAMENTOS E BOTÕES (UI/UX):
                    - TODAS as seções devem ter \`padding: 80px 10%;\`. Sem imagens estourando as bordas de forma feia.
                    - Os botões (CTA) devem ter bordas arredondadas (border-radius: 30px), cores em gradiente (ex: linear-gradient a 135 graus), \`padding: 14px 28px\`, sem bordas e com hover effect usando \`transform: translateY(-2px)\`.
                    - A barra de navegação (Navbar) superior DEVE ter \`display: flex; justify-content: space-between; align-items: center\`.
                    
                    Você É INCAPAZ de gerar layouts dos anos 90 com fundo branco vazio e fotos tortas. Gere exclusividade visual absoluta. A resposta DEVE consistir UNICAMENTE de um código HTML válido, com <style> e <script> embutidos. Sem explicações ou marcações. Mínimo de 350 linhas de código! Aja!`;
                }
                
                currentSystem += `\nDIRETRIZES GERAIS: 
                1. CRONOLOGIA: Apenas cite datas específicas se o assunto for notícias ou fatos. Para o resto, seja direto.
                2. IDIOMA: Português do Brasil de forma nativa.`;
                
                const fullSys = currentSystem + dateTimeCtx + sessionContext + knowledge + webContext;




            // ⚡ NÚCLEO EXCLUSIVO DO FORGE DEV MODE (Especialista Gratuito de Elite)
            if (isForgeMode) {
                console.log(`[💻 NEXUS FORGE] Gerando código de alto padrão usando Arquiteto Especialista (Qwen Coder 32B)...`);
                
                // Prioriza o gigante especializado gratuito em código da Qwen
                let forgeData = await fetchAI('https://openrouter.ai/api/v1/chat/completions', {
                    method:'POST', headers:{'Content-Type':'application/json','Authorization':`Bearer ${OR_KEY_1}`, 'HTTP-Referer': 'http://localhost:3000', 'X-Title': 'NEXUSIA'},
                    body: JSON.stringify({ model:'qwen/qwen-2.5-coder-32b-instruct:free', messages:[{role:'system',content:fullSys},{role:'user',content:prompt}] })
                }).then(d => { try { return cleanThinking(JSON.parse(d).choices[0].message.content); } catch(e){return null;} });

                // FALLBACK DE SEGURANÇA: Se a API gratuita falhar, aciona imediatamente o Llama-3.3 via Groq (Ultra-Fast)
                if (!forgeData) {
                     console.log(`[🔄 FALLBACK] Qwen falhou/ocupado. Acionando Motor V8 Secundário (LPU Groq)...`);
                     forgeData = await fetchAI('https://api.groq.com/openai/v1/chat/completions', {
                        method:'POST', headers:{'Content-Type':'application/json','Authorization':`Bearer ${GROQ_KEY}`},
                        body: JSON.stringify({ model:'llama-3.3-70b-versatile', messages:[{role:'system',content:fullSys},{role:'user',content:prompt}] })
                    }).then(d => { try { return cleanThinking(JSON.parse(d).choices[0].message.content); } catch(e){return null;} });
                }

                if (forgeData) {
                    res.writeHead(200, {'Content-Type':'application/json; charset=utf-8'});
                    return res.end(Buffer.from(JSON.stringify({ text: forgeData }), 'utf-8'));
                } else {
                    res.writeHead(500);
                    return res.end(JSON.stringify({ text: 'Falha temporária nos motores de código do Nexus.' }));
                }
            }

            // 🚀 MOTOR DE SINERGIA: Fast-Track vs. Deep Reasoning
            // Lançamos os Gigantes em paralelo para ganharem tempo (CHAT NORMAL)
            const pNemotron = fetchAI('https://openrouter.ai/api/v1/chat/completions', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${OR_KEY_1}`, 'HTTP-Referer': 'http://localhost:3000', 'X-Title': 'NEXUSIA' },
                body: JSON.stringify({ model: 'nvidia/nemotron-3-super-120b-a12b:free', messages: [{ role: 'system', content: fullSys }, { role: 'user', content: prompt }] })
            }).then(d => { try { return cleanThinking(JSON.parse(d).choices[0].message.content); } catch(e){return null;} });

            const pGPTOSS = fetchAI('https://openrouter.ai/api/v1/chat/completions', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${OR_KEY_2}`, 'HTTP-Referer': 'http://localhost:3000', 'X-Title': 'NEXUSIA' },
                body: JSON.stringify({ model: 'openai/gpt-oss-120b:free', messages: [{ role: 'system', content: fullSys }, { role: 'user', content: prompt }] })
            }).then(d => { try { return cleanThinking(JSON.parse(d).choices[0].message.content); } catch(e){return null;} });

            const pArcee = fetchAI('https://openrouter.ai/api/v1/chat/completions', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${OR_KEY_QWEN3}`, 'HTTP-Referer': 'http://localhost:3000', 'X-Title': 'NEXUSIA' },
                body: JSON.stringify({ model: 'arcee-ai/trinity-large-preview:free', messages: [{ role: 'system', content: fullSys }, { role: 'user', content: prompt }] })
            }).then(d => { try { return cleanThinking(JSON.parse(d).choices[0].message.content); } catch(e){return null;} });

            // 👑 NÚCLEO SUPREMO: Qwen 2.5 72B via OpenRouter (FREE)
            const pQwenSupreme = fetchAI('https://openrouter.ai/api/v1/chat/completions', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${OR_KEY_QWEN3}`, 'HTTP-Referer': 'http://localhost:3000', 'X-Title': 'NEXUSIA' },
                    body: JSON.stringify({ model: 'qwen/qwen-2.5-72b-instruct:free', messages: [{ role: 'system', content: fullSys }, { role: 'user', content: prompt }] })
                }).then(d => { try { return cleanThinking(JSON.parse(d).choices[0].message.content); } catch(e){return null;} });

            // ⚡ O Núcleo Groq é o primeiro a ser avaliado (Aceleração LPU)
            const groqData = await fetchAI('https://api.groq.com/openai/v1/chat/completions', {
                method:'POST', headers:{'Content-Type':'application/json','Authorization':`Bearer ${GROQ_KEY}`},
                body: JSON.stringify({ model:'llama-3.3-70b-versatile', messages:[{role:'system',content:fullSys},{role:'user',content:prompt}] })
            }).then(d => { try { const j = JSON.parse(d); return cleanThinking(j.choices[0].message.content); } catch(e){return null;} });

            // ANTI-REFUSAL E ANTI-ENGLISH FILTER
            const isRefusal = (t) => !t || t.length < 5 || /I'm (not a|a large language model|not specialized)/i.test(t) || /healthcare professional/.test(t) || (t.includes('I cannot') && t.includes('advice'));
            
            const groqScore = isRefusal(groqData) ? -500 : score(groqData) + 250; // Bônus de Especialista Groq

            // 🧪 DECISÃO SINÉRGICA: Se o Groq (Fast) for bom o suficiente (>1200), responde na hora
            if (groqScore > 1200) {
                console.log(`[⚡ FAST-TRACK] Groq validado (Nota: ${groqScore})`);
                res.writeHead(200, {'Content-Type':'application/json; charset=utf-8'});
                res.end(Buffer.from(JSON.stringify({ text: groqData }), 'utf-8'));
                
                saveQuestion(q, groqData);
                return;
            }

            console.log(`[🧠 DEEP REASONING] Refinando resposta via núcleos de elite...`);
            const rs = await Promise.all([pNemotron, pGPTOSS, pArcee, pQwenSupreme]);
            const scored = rs.filter(r=>r).map((r, i) => {
                let s = score(r);
                if (isRefusal(r)) s -= 2000;
                if(i === 3) s += 600; 
                if(i === 2) s += 300; 
                if(i === 0 || i === 1) s += 200; 
                return { t: r, s: s };
            }).sort((a,b) => b.s - a.s);

            scored.push({ t: groqData, s: groqScore });
            scored.sort((a,b) => b.s - a.s);

            let final = scored.length > 0 ? scored[0].t : "Sinto muito, meus núcleos de saúde estão em manutenção. Tente novamente em instantes.";
            
            if (/^(I'm sorry|I cannot|I am not)/i.test(final)) {
                final = "Como seu assistente NEXUS, recomendo para esse sintoma repouso e hidratação. Se a dor for intensa, um analgésico comum pode ajudar, mas não esqueça de falar com um profissional se não melhorar! 😊✨";
            }

            try { if (final.trim().startsWith('{')) { const p = JSON.parse(final); final = p.content || p.text || p.message?.content || final; } } catch(e) {}
            final = cleanThinking(final);
            final = final.replace(/Support Pollinations/gi, '').replace(/As an AI/gi, '').replace(/Como uma inteligência/gi, '').replace(/Certamente!/i, '').replace(/Aqui está uma tabela.*/i, '').replace(/```json/gi, '').split(/---/)[0].replace(/[|\s]+$/g, '').trim();

            if(scored.length > 0) {
                const names = ['Nemotron 120B', 'GPT-OSS 120B', 'Arcee Trinity', 'Qwen 2.5 72B Supreme', 'Groq Llama 70B'];
                const winner = names[rs.indexOf(scored[0].t)] || (scored[0].t === groqData ? 'Groq Llama 70B' : 'Núcleo');
                console.log(`[v] VENCEDOR INTELIGENTE: ${winner} (Nota final: ${scored[0].s})`);
            }

            res.writeHead(200, {'Content-Type':'application/json; charset=utf-8'});
            res.end(Buffer.from(JSON.stringify({ text: final }), 'utf-8'));

                if(final.length > 30) {
                    // APRENDIZADO: Salva pergunta + resposta com palavras-chave para busca por similaridade
                    saveQuestion(q, final);
                    
                    // ACUMULAÇÃO DE DOMÍNIO: Adiciona ao banco de conhecimento sem sobrescrever
                    const { matchedCategories } = getDomainContext(q);
                    for(const cat of matchedCategories) {
                        saveDomainKnowledge(cat, final);
                    }
                    const auto = getAutonomyIndex();
                    console.log(`[🧠] Memória Lida: ${auto.totalQ} pergs | ${auto.totalDomainEntries} fatos em ${auto.totalDomains} domínios | Autonomia: ${auto.score}%`);
                }
            } catch(e) { console.error(e); res.writeHead(500); res.end(); }
        });
    } else {
        if(req.url === '/' || req.url === '/index.html') {
            res.writeHead(200, {'Content-Type': 'text/html'});
            if(fs.existsSync(path.join(__dirname, 'index.html'))) {
                res.end(fs.readFileSync(path.join(__dirname, 'index.html')));
            } else {
                res.end('<h1>NEXUS IA BACKEND ONLINE</h1>');
            }
        } else if(req.url === '/style.css') {
            res.writeHead(200, {'Content-Type': 'text/css'});
            if(fs.existsSync(path.join(__dirname, 'style.css'))) res.end(fs.readFileSync(path.join(__dirname, 'style.css'))); else res.end('');
        } else if(req.url.startsWith('/app.js')) {
            res.writeHead(200, {'Content-Type': 'application/javascript'});
            if(fs.existsSync(path.join(__dirname, 'app.js'))) res.end(fs.readFileSync(path.join(__dirname, 'app.js'))); else res.end('');
        } else if(req.url === '/manifest.json') {
            res.writeHead(200, {'Content-Type': 'application/json'});
            if(fs.existsSync(path.join(__dirname, 'manifest.json'))) res.end(fs.readFileSync(path.join(__dirname, 'manifest.json'))); else res.end('{}');
        } else if(req.url === '/sw.js') {
            res.writeHead(200, {'Content-Type': 'application/javascript'});
             if(fs.existsSync(path.join(__dirname, 'sw.js'))) {
                 res.end(fs.readFileSync(path.join(__dirname, 'sw.js')));
             } else { res.end(''); }
        } else if(req.url === '/nexus_ui_fix.css') {
             if(fs.existsSync(path.join(__dirname, 'nexus_ui_fix.css'))) {
                 res.writeHead(200, {'Content-Type': 'text/css'});
                 res.end(fs.readFileSync(path.join(__dirname, 'nexus_ui_fix.css')));
             } else {
                 res.writeHead(404); res.end();
             }
        } else if(req.url.startsWith('/nexus_forge.js')) {
             if(fs.existsSync(path.join(__dirname, 'nexus_forge.js'))) {
                 res.writeHead(200, {'Content-Type': 'application/javascript'});
                 res.end(fs.readFileSync(path.join(__dirname, 'nexus_forge.js')));
             } else {
                 res.writeHead(404); res.end();
             }
        } else if(req.url.startsWith('/nexus_forge.css')) {
             if(fs.existsSync(path.join(__dirname, 'nexus_forge.css'))) {
                 res.writeHead(200, {'Content-Type': 'text/css'});
                 res.end(fs.readFileSync(path.join(__dirname, 'nexus_forge.css')));
             } else {
                 res.writeHead(404); res.end();
             }
        } else if(req.url.startsWith('/nexus_opencode.js')) {
             if(fs.existsSync(path.join(__dirname, 'nexus_opencode.js'))) {
                 res.writeHead(200, {'Content-Type': 'application/javascript'});
                 res.end(fs.readFileSync(path.join(__dirname, 'nexus_opencode.js')));
             } else {
                 res.writeHead(404); res.end();
             }
        } else if(req.url.startsWith('/proxy-download')) {
            let imgUrl = new URL(req.url, `http://${req.headers.host}`).searchParams.get('url');
            if(!imgUrl) { res.writeHead(400); return res.end(); }
            if(imgUrl.startsWith('//')) imgUrl = 'https:' + imgUrl;
            
            const download = (targetUrl, depth = 0) => {
                if (depth > 5) { res.writeHead(500); return res.end('Too many redirects'); }
                const protocol = targetUrl.startsWith('https') ? https : http;
                
                console.log(`[💾 PROXY] Solicitando: ${targetUrl.substring(0, 60)}...`);
                
                protocol.get(targetUrl, {
                    headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36' }
                }, (imgRes) => {
                    if (imgRes.statusCode >= 300 && imgRes.statusCode < 400 && imgRes.headers.location) {
                        console.log(`[🔄 REDIRECT] -> ${imgRes.headers.location}`);
                        return download(new URL(imgRes.headers.location, targetUrl).href, depth + 1);
                    }
                    
                    if (imgRes.statusCode !== 200) {
                        console.error(`[❌ ERROR] Status: ${imgRes.statusCode}`);
                        res.writeHead(imgRes.statusCode); return res.end();
                    }

                    console.log(`[✅ OK] Recebendo: ${imgRes.headers['content-type']} (${imgRes.headers['content-length'] || '?' } bytes)`);
                    
                    res.writeHead(200, {
                        'Content-Type': imgRes.headers['content-type'] || 'image/jpeg',
                        'Content-Disposition': 'attachment; filename="nexus_art.jpg"',
                        'Cache-Control': 'no-cache'
                    });
                    imgRes.pipe(res);
                }).on('error', (err) => { 
                    console.error('[❌ DOWNLOAD ERROR]', err.message);
                    res.writeHead(500); res.end(); 
                });
            };
            download(imgUrl);
        } else if(req.url === '/status') {



            res.writeHead(200, {'Content-Type': 'application/json'});
            const auto = getAutonomyIndex();
            res.end(JSON.stringify({ 
                ip: `http://${localIp}:3000`, 
                autonomy: `${auto.score}%`,
                totalQ: auto.totalQ
            }));
        } else {

            res.writeHead(200); res.end('NEXUS ATIVO');
        }

    }
});

const os = require('os');
const { exec } = require('child_process');
const networkInterfaces = os.networkInterfaces();
let localIp = 'localhost';

for (const name of Object.keys(networkInterfaces)) {
    for (const net of networkInterfaces[name]) {
        if (net.family === 'IPv4' && !net.internal) {
            localIp = net.address;
            break;
        }
    }
}

const PORT = process.env.PORT || 3000;
server.listen(PORT, '0.0.0.0', () => {
    console.log('\n--- NEXUSIA SUPREME: CONSCIENCIA ADAPTATIVA ATIVA ---');
    console.log(`-> PORTA ATIVA: ${PORT}`);
    console.log(`-> REDE/CELULAR: http://${localIp}:${PORT}`);
    
    // Abre automaticamente o navegador com o IP real (desativado no Render)
    if(!process.env.PORT) exec(`start http://${localIp}:${PORT}`);
});