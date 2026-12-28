const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const helmet = require('helmet');

const app = express();
app.use(helmet({ contentSecurityPolicy: false }));

const server = http.createServer(app);
const io = new Server(server, { maxHttpBufferSize: 5e6 });

// Lê o index.html e o client.js da mesma pasta onde está o server.js
app.use(express.static(__dirname));

let filaDeEspera = [];
const ipsBanidos = new Map();
const conexoesPorIp = new Map();
const palavrasProibidas = ['http://', 'https://', '.com', '.br', 'palavrao1', 'palavrao2'];

const TEMPO_PARA_LIGAR_MS = 5 * 60 * 1000;
const DURACAO_MAX_LIGACAO_MS = 10 * 60 * 1000;

function obterIp(socket) {
    const forwarded = socket.handshake.headers['x-forwarded-for'];
    return forwarded ? forwarded.split(',')[0].trim() : socket.handshake.address;
}

io.use((socket, next) => {
    const ip = obterIp(socket);
    const agora = Date.now();
    if (ipsBanidos.has(ip)) {
        const expiraEm = ipsBanidos.get(ip);
        if (agora < expiraEm) {
            return next(new Error(`Bloqueado temporariamente. Tente em ${Math.ceil((expiraEm - agora) / 60000)} min.`));
        }
        ipsBanidos.delete(ip);
    }
    const qtd = conexoesPorIp.get(ip) || 0;
    if (qtd >= 2) return next(new Error('Muitas conexões do mesmo aparelho.'));
    conexoesPorIp.set(ip, qtd + 1);
    socket.userIp = ip;
    next();
});

io.on('connection', (socket) => {
    socket.ultimoEnvio = 0;
    socket.ultimaBusca = 0;

    socket.on('procurar', (prefs) => {
        const agora = Date.now();
        if (agora - socket.ultimaBusca < 1500) return;
        socket.ultimaBusca = agora;

        filaDeEspera = filaDeEspera.filter(u => u.id !== socket.id);

        const meuGenero = (prefs && prefs.meuGenero) || 'outro';
        const buscaGenero = (prefs && prefs.buscaGenero) || 'todos';
        socket.meuGenero = meuGenero;
        socket.buscaGenero = buscaGenero;

        const indicePar = filaDeEspera.findIndex(candidato => {
            const euAceitoEle = (buscaGenero === 'todos' || buscaGenero === candidato.meuGenero);
            const eleMeAceita = (candidato.buscaGenero === 'todos' || candidato.buscaGenero === meuGenero);
            return euAceitoEle && eleMeAceita;
        });

        if (indicePar !== -1) {
            const parceiro = filaDeEspera.splice(indicePar, 1)[0];
            const sala = `sala_${socket.id}_${parceiro.id}`;
            socket.join(sala);
            parceiro.join(sala);

            const horaInicio = Date.now();
            socket.salaAtual = sala;
            parceiro.salaAtual = sala;
            socket.inicioChat = horaInicio;
            parceiro.inicioChat = horaInicio;
            socket.parceiroSocket = parceiro;
            parceiro.parceiroSocket = socket;

            socket.emit('chat_iniciado', { tempoParaLigar: TEMPO_PARA_LIGAR_MS, generoParceiro: parceiro.meuGenero });
            parceiro.emit('chat_iniciado', { tempoParaLigar: TEMPO_PARA_LIGAR_MS, generoParceiro: socket.meuGenero });
        } else {
            filaDeEspera.push(socket);
            socket.emit('aguardando');
        }
    });

    socket.on('mensagem', (texto) => {
        if (!socket.salaAtual || typeof texto !== 'string') return;
        const agora = Date.now();
        if (agora - socket.ultimoEnvio < 800) {
            socket.emit('aviso_spam', 'Devagar! Envie mensagens com calma.');
            return;
        }
        socket.ultimoEnvio = agora;
        const textoLimpo = texto.trim().slice(0, 500);
        if (!textoLimpo) return;
        if (palavrasProibidas.some(p => textoLimpo.toLowerCase().includes(p))) {
            socket.emit('aviso_spam', 'Mensagem bloqueada: links ou palavras não permitidas.');
            return;
        }
        socket.to(socket.salaAtual).emit('nova_mensagem', textoLimpo);
    });

    socket.on('enviar_midia', (dados) => {
        if (!socket.salaAtual || typeof dados !== 'object') return;
        const agora = Date.now();
        if (agora - socket.ultimoEnvio < 2000) {
            socket.emit('aviso_spam', 'Aguarde 2 segundos entre mídias.');
            return;
        }
        socket.ultimoEnvio = agora;
        if ((dados.tipo === 'imagem' && dados.conteudo?.startsWith('data:image/')) ||
            (dados.tipo === 'audio' && dados.conteudo?.startsWith('data:audio/'))) {
            socket.to(socket.salaAtual).emit('nova_midia', dados);
        }
    });

    socket.on('denunciar_parceiro', () => {
        const alvo = socket.parceiroSocket;
        if (!alvo) return;
        alvo.denuncias = (alvo.denuncias || 0) + 1;
        if (alvo.denuncias >= 2) {
            ipsBanidos.set(alvo.userIp, Date.now() + 30 * 60 * 1000);
            alvo.emit('banido', 'Você foi suspenso por 30 minutos devido a denúncias.');
            alvo.disconnect(true);
        }
        encerrarConversa();
    });

    socket.on('webrtc_sinal', (dados) => {
        if (!socket.salaAtual || typeof dados !== 'object') return;
        if (dados.offer && (Date.now() - (socket.inicioChat || 0) < TEMPO_PARA_LIGAR_MS)) {
            socket.emit('aviso_spam', 'A ligação libera após 5 minutos de conversa.');
            return;
        }
        if (dados.answer) {
            clearTimeout(socket.timerLigacao);
            if (socket.parceiroSocket) clearTimeout(socket.parceiroSocket.timerLigacao);
            const salaAtual = socket.salaAtual;
            const timer = setTimeout(() => {
                io.to(salaAtual).emit('ligacao_encerrada', 'Limite de 10 minutos atingido.');
            }, DURACAO_MAX_LIGACAO_MS);
            socket.timerLigacao = timer;
            if (socket.parceiroSocket) socket.parceiroSocket.timerLigacao = timer;
        }
        socket.to(socket.salaAtual).emit('webrtc_sinal', dados);
    });

    socket.on('encerrar_ligacao', () => {
        clearTimeout(socket.timerLigacao);
        if (socket.parceiroSocket) clearTimeout(socket.parceiroSocket.timerLigacao);
        if (socket.salaAtual) socket.to(socket.salaAtual).emit('ligacao_encerrada', 'Ligação encerrada.');
    });

    const encerrarConversa = () => {
        clearTimeout(socket.timerLigacao);
        filaDeEspera = filaDeEspera.filter(u => u.id !== socket.id);
        if (socket.salaAtual) {
            socket.to(socket.salaAtual).emit('parceiro_saiu');
            socket.leave(socket.salaAtual);
            socket.salaAtual = null;
        }
        if (socket.parceiroSocket) {
            clearTimeout(socket.parceiroSocket.timerLigacao);
            socket.parceiroSocket.parceiroSocket = null;
            socket.parceiroSocket = null;
        }
    };

    socket.on('sair_chat', encerrarConversa);
    socket.on('disconnect', () => {
        encerrarConversa();
        const qtd = conexoesPorIp.get(socket.userIp) || 1;
        if (qtd <= 1) conexoesPorIp.delete(socket.userIp);
        else conexoesPorIp.set(socket.userIp, qtd - 1);
    });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log(`Servidor rodando na porta ${PORT}`));
