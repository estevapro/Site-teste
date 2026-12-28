const socket = io();

const telaInicio = document.getElementById('telaInicio');
const btnEntrarChat = document.getElementById('btnEntrarChat');
const tituloParceiro = document.getElementById('tituloParceiro');
const divMensagens = document.getElementById('mensagens');
const inputMsg = document.getElementById('inputMsg');
const btnEnviar = document.getElementById('btnEnviar');
const btnProximo = document.getElementById('btnProximo');
const btnLigar = document.getElementById('btnLigar');
const btnDenunciar = document.getElementById('btnDenunciar');
const btnFoto = document.getElementById('btnFoto');
const inputFoto = document.getElementById('inputFoto');
const btnAudio = document.getElementById('btnAudio');
const statusLigacao = document.getElementById('statusLigacao');
const audioRemoto = document.getElementById('audioRemoto');

const iconeTelefone = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z"/></svg>';

let meuGenero = 'homem';
let buscaGenero = 'todos';
let emConversa = false, emLigacao = false, ligacaoLiberada = false;
let peerConnection = null, streamLocal = null;
let intervaloDesbloqueio = null, intervaloChamada = null;
let mediaRecorder = null, audioChunks = [], gravandoAudio = false;

const rtcConfig = { iceServers: [{ urls: 'stun:stun.l.' + 'google.com:19302' }] };

function configurarSelecao(idGrupo, callback) {
    const botoes = document.querySelectorAll(`#${idGrupo} .btn-opcao`);
    botoes.forEach(btn => {
        btn.addEventListener('click', () => {
            botoes.forEach(b => b.classList.remove('ativo'));
            btn.classList.add('ativo');
            callback(btn.dataset.valor);
        });
    });
}
configurarSelecao('grupoMeuGenero', (val) => { meuGenero = val; });
configurarSelecao('grupoBuscaGenero', (val) => { buscaGenero = val; });

btnEntrarChat.addEventListener('click', () => {
    telaInicio.style.display = 'none';
    buscarParceiro();
});

function buscarParceiro() {
    if (emConversa) socket.emit('sair_chat');
    resetarInterface('', '');
    divMensagens.innerHTML = '';
    tituloParceiro.textContent = 'Buscando...';
    statusLigacao.textContent = 'Procurando alguém online';
    btnProximo.disabled = true;
    socket.emit('procurar', { meuGenero, buscaGenero });
}

function adicionarLog(texto, classe) {
    if (!texto) return;
    const div = document.createElement('div');
    div.className = classe;
    div.textContent = texto;
    divMensagens.appendChild(div);
    divMensagens.scrollTop = divMensagens.scrollHeight;
}

function adicionarBalaoTexto(texto, ehMeu) {
    const div = document.createElement('div');
    div.className = `balao ${ehMeu ? 'msg-eu' : 'msg-estranho'}`;
    div.textContent = texto;
    divMensagens.appendChild(div);
    divMensagens.scrollTop = divMensagens.scrollHeight;
}

function adicionarBalaoMidia(tipo, conteudo, ehMeu) {
    const div = document.createElement('div');
    div.className = `balao ${ehMeu ? 'msg-eu' : 'msg-estranho'}`;
    if (tipo === 'imagem') {
        const img = document.createElement('img');
        img.src = conteudo;
        div.appendChild(img);
    } else if (tipo === 'audio') {
        const audio = document.createElement('audio');
        audio.controls = true;
        audio.src = conteudo;
        div.appendChild(audio);
    }
    divMensagens.appendChild(div);
    divMensagens.scrollTop = divMensagens.scrollHeight;
}

socket.on('connect_error', (err) => {
    divMensagens.innerHTML = '';
    adicionarLog(err.message, 'aviso');
    btnProximo.disabled = true;
});

socket.on('banido', (motivo) => {
    resetarInterface(motivo, 'aviso');
    btnProximo.disabled = true;
});

btnDenunciar.addEventListener('click', () => {
    if (!emConversa) return;
    if (confirm('Denunciar este usuário e encerrar o chat?')) {
        socket.emit('denunciar_parceiro');
        resetarInterface('Usuário denunciado e conversa encerrada.', 'aviso');
    }
});

btnProximo.addEventListener('click', buscarParceiro);

socket.on('aguardando', () => {
    adicionarLog('Aguardando alguém compatível entrar...', 'status');
    setTimeout(() => { btnProximo.disabled = false; }, 1500);
});

socket.on('chat_iniciado', (dados) => {
    emConversa = true;
    ligacaoLiberada = false;
    divMensagens.innerHTML = '';
    const nomes = { homem: 'Homem', mulher: 'Mulher', outro: 'Outros' };
    tituloParceiro.textContent = nomes[dados.generoParceiro] || 'Estranho';
    statusLigacao.textContent = 'Online agora';
    adicionarLog('Conectado! A ligação libera em 5 minutos.', 'status');

    inputMsg.disabled = false;
    btnEnviar.disabled = false;
    btnFoto.disabled = false;
    btnAudio.disabled = false;
    btnDenunciar.disabled = false;
    btnProximo.disabled = false;
    btnProximo.textContent = 'Próximo';
    inputMsg.focus();
    iniciarContagemDesbloqueioLigacao(dados.tempoParaLigar || 300000);
});
function iniciarContagemDesbloqueioLigacao(tempoMs) {
    clearInterval(intervaloDesbloqueio);
    let segs = Math.floor(tempoMs / 1000);
    btnLigar.disabled = true;
    const atualizar = () => {
        if (segs <= 0) {
            clearInterval(intervaloDesbloqueio);
            ligacaoLiberada = true;
            btnLigar.disabled = false;
            btnLigar.innerHTML = iconeTelefone;
            adicionarLog('Ligação de voz liberada! (Máx 10 min)', 'status');
            return;
        }
        btnLigar.textContent = `${Math.floor(segs / 60)}:${String(segs % 60).padStart(2, '0')}`;
        segs--;
    };
    atualizar();
    intervaloDesbloqueio = setInterval(atualizar, 1000);
}

socket.on('nova_mensagem', (texto) => adicionarBalaoTexto(texto, false));
socket.on('nova_midia', (dados) => adicionarBalaoMidia(dados.tipo, dados.conteudo, false));
socket.on('aviso_spam', (msg) => adicionarLog(msg, 'aviso'));
socket.on('parceiro_saiu', () => resetarInterface('A pessoa saiu da conversa.', 'status'));

function resetarInterface(mensagemLog, classeLog) {
    emConversa = false;
    ligacaoLiberada = false;
    clearInterval(intervaloDesbloqueio);
    encerrarAudio();
    pararGravacaoAudio(false);
    if (mensagemLog) {
        adicionarLog(mensagemLog, classeLog);
        tituloParceiro.textContent = 'Desconectado';
        statusLigacao.textContent = 'Clique em Novo Chat';
    }
    inputMsg.disabled = true; btnEnviar.disabled = true; btnFoto.disabled = true;
    btnAudio.disabled = true; btnLigar.disabled = true; btnLigar.innerHTML = iconeTelefone;
    btnDenunciar.disabled = true; btnProximo.textContent = 'Novo Chat';
}

function enviarMensagem() {
    const texto = inputMsg.value.trim();
    if (texto && emConversa) {
        socket.emit('mensagem', texto);
        adicionarBalaoTexto(texto, true);
        inputMsg.value = '';
    }
}

btnEnviar.addEventListener('click', enviarMensagem);
inputMsg.addEventListener('keypress', (e) => { if (e.key === 'Enter') enviarMensagem(); });
btnFoto.addEventListener('click', () => { if (emConversa) inputFoto.click(); });

inputFoto.addEventListener('change', (e) => {
    const arquivo = e.target.files[0];
    if (!arquivo || !emConversa) return;
    const leitor = new FileReader();
    leitor.onload = (evento) => {
        const img = new Image();
        img.onload = () => {
            const canvas = document.createElement('canvas');
            const MAX_LARGURA = 800;
            let largura = img.width, altura = img.height;
            if (largura > MAX_LARGURA) { altura *= MAX_LARGURA / largura; largura = MAX_LARGURA; }
            canvas.width = largura; canvas.height = altura;
            canvas.getContext('2d').drawImage(img, 0, 0, largura, altura);
            const imagemComprimida = canvas.toDataURL('image/jpeg', 0.7);
            socket.emit('enviar_midia', { tipo: 'imagem', conteudo: imagemComprimida });
            adicionarBalaoMidia('imagem', imagemComprimida, true);
        };
        img.src = evento.target.result;
    };
    leitor.readAsDataURL(arquivo);
    inputFoto.value = '';
});

btnAudio.addEventListener('click', async () => {
    if (!emConversa) return;
    if (!gravandoAudio) {
        try {
            const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
            mediaRecorder = new MediaRecorder(stream);
            audioChunks = [];
            mediaRecorder.ondataavailable = (e) => { if (e.data.size > 0) audioChunks.push(e.data); };
            mediaRecorder.onstop = () => {
                stream.getTracks().forEach(t => t.stop());
                if (audioChunks.length === 0 || !emConversa) return;
                const audioBlob = new Blob(audioChunks, { type: 'audio/webm' });
                const leitor = new FileReader();
                leitor.onloadend = () => {
                    socket.emit('enviar_midia', { tipo: 'audio', conteudo: leitor.result });
                    adicionarBalaoMidia('audio', leitor.result, true);
                };
                leitor.readAsDataURL(audioBlob);
            };
            mediaRecorder.start();
            gravandoAudio = true;
            btnAudio.classList.add('gravando');
            inputMsg.placeholder = 'Gravando áudio...';
        } catch (err) { alert('Permita o acesso ao microfone.'); }
    } else { pararGravacaoAudio(true); }
});

function pararGravacaoAudio(enviar) {
    if (mediaRecorder && gravandoAudio) { if (!enviar) audioChunks = []; mediaRecorder.stop(); }
    gravandoAudio = false;
    btnAudio.classList.remove('gravando');
    inputMsg.placeholder = 'Mensagem';
}

async function iniciarConexaoWebRTC() {
    peerConnection = new RTCPeerConnection(rtcConfig);
    streamLocal = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
    streamLocal.getTracks().forEach(track => peerConnection.addTrack(track, streamLocal));
    peerConnection.ontrack = (event) => { audioRemoto.srcObject = event.streams[0]; };
    peerConnection.onicecandidate = (event) => { if (event.candidate) socket.emit('webrtc_sinal', { candidate: event.candidate }); };
}

btnLigar.addEventListener('click', async () => {
    if (!ligacaoLiberada) return;
    if (!emLigacao) {
        try {
            statusLigacao.textContent = 'Chamando...';
            await iniciarConexaoWebRTC();
            const oferta = await peerConnection.createOffer();
            await peerConnection.setLocalDescription(oferta);
            socket.emit('webrtc_sinal', { offer: oferta });
            atualizarEstadoBotaoLigar(true, false);
            adicionarLog('Você iniciou uma ligação de voz.', 'status');
        } catch (err) { alert('Permita o acesso ao microfone.'); statusLigacao.textContent = 'Online agora'; }
    } else {
        socket.emit('encerrar_ligacao');
        encerrarAudio();
        adicionarLog('Você encerrou a ligação.', 'status');
    }
});

socket.on('webrtc_sinal', async (dados) => {
    try {
        if (dados.offer) {
            if (!confirm('Chamada de voz recebida (máx 10 min). Aceitar?')) { socket.emit('encerrar_ligacao'); return; }
            await iniciarConexaoWebRTC();
            await peerConnection.setRemoteDescription(new RTCSessionDescription(dados.offer));
            const resposta = await peerConnection.createAnswer();
            await peerConnection.setLocalDescription(resposta);
            socket.emit('webrtc_sinal', { answer: resposta });
            atualizarEstadoBotaoLigar(true, true);
            adicionarLog('Ligação conectada.', 'status');
        } else if (dados.answer && peerConnection) {
            await peerConnection.setRemoteDescription(new RTCSessionDescription(dados.answer));
            iniciarCronometroChamada();
        } else if (dados.candidate && peerConnection) {
            await peerConnection.addIceCandidate(new RTCIceCandidate(dados.candidate));
        }
    } catch (e) { console.error(e); }
});

socket.on('ligacao_encerrada', (motivo) => { encerrarAudio(); adicionarLog(motivo || 'Ligação encerrada.', 'status'); });

function iniciarCronometroChamada() {
    clearInterval(intervaloChamada);
    let segs = 10 * 60;
    const atualizar = () => {
        if (segs <= 0) { clearInterval(intervaloChamada); return; }
        statusLigacao.textContent = `Em ligação (${Math.floor(segs / 60)}:${String(segs % 60).padStart(2, '0')})`;
        segs--;
    };
    atualizar();
    intervaloChamada = setInterval(atualizar, 1000);
}

function encerrarAudio() {
    clearInterval(intervaloChamada);
    if (peerConnection) { peerConnection.close(); peerConnection = null; }
    if (streamLocal) { streamLocal.getTracks().forEach(t => t.stop()); streamLocal = null; }
    atualizarEstadoBotaoLigar(false, false);
}

function atualizarEstadoBotaoLigar(ativo, iniciarTimer) {
    emLigacao = ativo;
    if (ativo) {
        btnLigar.innerHTML = iconeTelefone; btnLigar.classList.add('em-chamada');
        if (iniciarTimer) iniciarCronometroChamada();
    } else {
        btnLigar.innerHTML = iconeTelefone; btnLigar.classList.remove('em-chamada');
        if (emConversa) statusLigacao.textContent = 'Online agora';
    }
}

