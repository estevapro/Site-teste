const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

const PORT = process.env.PORT || 3000;

app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

let waitingUser = null;

io.on('connection', (socket) => {
  socket.on('find_partner', () => {
    if (socket.partner) {
      socket.partner.emit('partner_disconnected');
      socket.partner.partner = null;
      socket.partner = null;
    }

    if (waitingUser && waitingUser.id !== socket.id) {
      const partner = waitingUser;
      waitingUser = null;

      socket.partner = partner;
      partner.partner = socket;

      socket.emit('matched', { initiator: true });
      partner.emit('matched', { initiator: false });
    } else {
      waitingUser = socket;
      socket.emit('waiting');
    }
  });

  // Sinalização WebRTC (Vídeo e Áudio real)
  socket.on('webrtc_offer', (offer) => {
    if (socket.partner) socket.partner.emit('webrtc_offer', offer);
  });

  socket.on('webrtc_answer', (answer) => {
    if (socket.partner) socket.partner.emit('webrtc_answer', answer);
  });

  socket.on('webrtc_ice', (candidate) => {
    if (socket.partner) socket.partner.emit('webrtc_ice', candidate);
  });

  socket.on('send_message', (msg) => {
    if (socket.partner && msg.trim() !== '') {
      socket.partner.emit('receive_message', msg);
    }
  });

  socket.on('disconnect_call', () => {
    if (waitingUser && waitingUser.id === socket.id) waitingUser = null;
    if (socket.partner) {
      socket.partner.emit('partner_disconnected');
      socket.partner.partner = null;
      socket.partner = null;
    }
  });

  socket.on('disconnect', () => {
    if (waitingUser && waitingUser.id === socket.id) waitingUser = null;
    if (socket.partner) {
      socket.partner.emit('partner_disconnected');
      socket.partner.partner = null;
    }
  });
});

server.listen(PORT, () => {
  console.log(`EcoChat rodando na porta ${PORT}`);
});
