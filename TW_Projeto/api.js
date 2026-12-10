// api -> comunicação com o servidor
// subtsituir o server e o test

const SERV_URL = "http://twserver.alunos.dcc.fc.up.pt:8132";
const GROUP_ID = 32; 

let currentUser = null;   // {nick, password}, só depois do login ou do registo

// ------------------ auxiliar ------------------

function assertString(name, value) {
    if (typeof value !== "string" ||value.length === 0) {
        throw new Error(`${name} cannot be empty.`);
    }
}

// POST usando  JSON; 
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

// register: nick + password
async function apiRegister(nick, password) {
    assertString("Username", nick);
    assertString("Password", password);
    const data = await request("register", { nick, password });
    currentUser = { nick, password };
    return data;
}


async function apiJoin(){
    if (currentUser === null) {
        throw new Error("Please Login first.");
    }
    const {nick, password} = currentUser;
    const data = await request("join", {group: GROUP_ID, nick, password});
    return data.game;
}
 
function apiLeave(game){
    if (currentUser === null) {
        throw new Error("Please Login first.");
    }
    const {nick, password} = currentUser;
    return request("leave", {nick, password, game});
}

function apiDraw(game) {
    if (currentUser === null) {
        throw new Error("Please Login first.");
    }
    const {nick, password} = currentUser;
    return request("draw", {nick, password, game});
}

function apiNotify(game, position) {
    const {nick, password} = currentUser;
    //devolve o erro caso este ocorra
    return request("notify", {nick, password, game, position});
}


function apiRanking() {
    return request("ranking", {group: GROUP_ID});
}


// update: 
function apiUpdate(game, onMessage, onError) {
    const { nick } = currentUser;
    const url = `${SERV_URL}/update?nick=${encodeURIComponent(nick)}&game=${encodeURIComponent(game)}`;
    const eventSource = new EventSource(url);

    eventSource.onmessage = (event) => {
        const data = JSON.parse(event.data);
        if (data.error){
            onError(new Error(data.error));
        } 
        else onMessage(data);
    };

    eventSource.onerror = onError;
    return eventSource;
}
