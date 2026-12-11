const SERV_URL = "http://twserver.alunos.dcc.fc.up.pt:8132";   // servidor Node
const GROUP_ID = 32;  
let currentUser = null;   // nick, password guardado depois do login


// lança um erro se a string nao for valida
function assertString(name, value) {
    if (typeof value !== "string" ||value.length === 0) {
        throw new Error(`${name} must be a non empty valid string.`);
    }
}

// pedido POST em JSON
async function request(endpoint, payload) {
    const response = await fetch(`${SERV_URL}/${endpoint}`, {
        method: "POST",
        body: JSON.stringify(payload)
    });
 
    const data = await response.json();
    if (data.error) throw new Error(data.error);
    return data;
}

// PEDIDOS

// register e serve também de login
async function apiRegister(nick, password) {
    assertString("Username", nick);
    assertString("Password", password);
    const data = await request("register", { nick, password });
    currentUser = { nick, password };   // só guarda se o servidor aceitou
    return data;
}

// join: pede um jogo ao servidor; devolve o id do jogo
async function apiJoin(){
    if (currentUser === null) {  // ainda nao esta autenticado
        throw new Error("Please Login first.");
    }
    const {nick, password} = currentUser;
    const data = await request("join", {group: GROUP_ID, nick, password});
    return data.game;
}

// leave: sai do jogo
function apiLeave(game){
    if (currentUser === null) {
        throw new Error("Please Login first.");
    }
    const {nick, password} = currentUser;
    return request("leave", {nick, password, game});
}

// draw: empate
function apiDraw(game) {
    if (currentUser === null) {
        throw new Error("Please Login first.");
    }
    const {nick, password} = currentUser;
    return request("draw", {nick, password, game});
}

// notify: envia 1 casa da jogada, peça a mover, destino, casas da captura,
// a mesma casa repetida para terminar a captura, ou a peça do adversário a soprar
function apiNotify(game, position) {
    const {nick, password} = currentUser;
    //devolve o erro caso este ocorra
    return request("notify", {nick, password, game, position});
}

// ranking: tabela com os 10 melhores do grupo 
function apiRanking() {
    return request("ranking", {group: GROUP_ID});
}


// update: abre uma ligação SSE, o GET com parâmetros urlencoded que fica aberta;
// o servidor manda o estado do jogo sempre que algo muda e onMessage é chamado em cada mensagem.
// devolve o EventSource para ser fechado no fim do jogo
function apiUpdate(game, onMessage, onError) {
    const { nick } = currentUser;
    const url = `${SERV_URL}/update?nick=${encodeURIComponent(nick)}&game=${encodeURIComponent(game)}`;
    const eventSource = new EventSource(url);

    // cada mensagem traz o estado em JSON 
    eventSource.onmessage = (event) => {
        const data = JSON.parse(event.data);
        if (data.error){
            onError(new Error(data.error));
        } 
        else onMessage(data);
    };

    eventSource.onerror = onError;   // falha na ligação ao servidor
    return eventSource;
}