// formulario de login
window.addEventListener("load", () => {
    const status = document.getElementById("login-status");

    document.getElementById("panel-register").addEventListener("submit", async (e) => {
        e.preventDefault();
        const nick = document.getElementById("reg-user").value;
        const password = document.getElementById("reg-pass").value;
        try {
            await apiRegister(nick, password);
            status.innerHTML = "Successfully authenticated";
            setTimeout(closePopup, 1000);   
        } catch (err) {
            status.innerHTML = "Error: " + err.message;
        }
    });
});