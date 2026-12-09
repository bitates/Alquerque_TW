// captura.js - a peça desliza no canvas da casa de origem para a de destino

// centro da casa no canvas (400x400, como o viewBox do SVG)
function centroCasa(row, col) {
    let x = 25 + col * 87.5;
    let y = 25 + row * 87.5;
    if (onlineMyId === 2) {        // tabuleiro rodado
        x = 400 - x;
        y = 400 - y;
    }
    return { x: x, y: y };
}

// desliza a peça de "de" para "para" ({row, col}) em 0,4 segundos
function animarMovimento(de, para, owner) {
    const canvas = document.getElementById("capture-canvas");
    const gc = canvas.getContext("2d");
    const a = centroCasa(de.row, de.col);
    const b = centroCasa(para.row, para.col);
    const circulo = document.querySelector('.pieces circle[data-row="' + para.row + '"][data-col="' + para.col + '"]');

    circulo.style.visibility = "hidden";   // a peça do destino só aparece quando chegar
    canvas.style.zIndex = 2;               // canvas por cima do tabuleiro
    let inicio = null;

    function frame(agora) {
        if (inicio === null) inicio = agora;
        const t = (agora - inicio) / 400;  // vai de 0 a 1
        canvas.width = canvas.width;       // limpa o canvas

        if (t >= 1) {                      // chegou: volta tudo ao normal
            circulo.style.visibility = "visible";
            canvas.style.zIndex = 0;
            return;
        }
        gc.beginPath();
        gc.arc(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t, 20, 0, 2 * Math.PI);
        gc.fillStyle = owner === 1 ? theme.p1 : theme.p2;
        gc.fill();
        window.requestAnimationFrame(frame);
    }
    window.requestAnimationFrame(frame);
}
