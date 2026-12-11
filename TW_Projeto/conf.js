// configurações do servidor
module.exports.port = 8132; // grupo 32
module.exports.documentRoot = '/users/home/up202407302/TW_Projeto';   // pasta do jogo no twserver
module.exports.defaultIndex = 'index.html';
// tipo Content-Type enviado de acordo com a extensao
module.exports.mediaTypes = {
    'html': 'text/html',
    'css':  'text/css',
    'js':   'application/javascript',
    'png':  'image/png',
    'mp3':  'audio/mpeg',
    'ttf':  'font/ttf'
};
