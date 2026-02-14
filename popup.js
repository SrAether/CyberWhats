// ════════════════════════════════════════════════════════════════════
// ⚡ CyberWhats Settings - Popup Logic ⚡
// Author: Aether
// GitHub: https://github.com/SrAether/
// ════════════════════════════════════════════════════════════════════

const defaultOptions = {
    density: 400, // Menor valor = Más columnas (invertido visualmente en UI)
    speed: 50,    // Intervalo en ms
    baseColor: '#00b000',
    glowColor: '#00ffff',
    easterEggs: true
};

function updateLabels() {
    // Actualizar textos si es necesario (ej: mostrar valor numérico)
    // Por ahora simple
}

function saveOptions() {
    const density = parseInt(document.getElementById('density').value);
    const speed = parseInt(document.getElementById('speed').value);
    const baseColor = document.getElementById('baseColor').value;
    const glowColor = document.getElementById('glowColor').value;
    const easterEggs = document.getElementById('easterEggs').checked;

    chrome.storage.local.set({
        density: density,
        speed: speed,
        baseColor: baseColor,
        glowColor: glowColor,
        easterEggs: easterEggs
    }, () => {
        // Opcional: Mostrar feedback de guardado
        console.log('Options saved');
    });
}

function restoreOptions() {
    chrome.storage.local.get(defaultOptions, (items) => {
        document.getElementById('density').value = items.density;
        document.getElementById('speed').value = items.speed;
        document.getElementById('baseColor').value = items.baseColor;
        document.getElementById('glowColor').value = items.glowColor;
        document.getElementById('easterEggs').checked = items.easterEggs;
    });
}

function resetOptions() {
    chrome.storage.local.set(defaultOptions, () => {
        restoreOptions();
    });
}

document.addEventListener('DOMContentLoaded', restoreOptions);

// Listeners
document.getElementById('density').addEventListener('input', saveOptions);
document.getElementById('speed').addEventListener('input', saveOptions);
document.getElementById('baseColor').addEventListener('input', saveOptions);
document.getElementById('glowColor').addEventListener('input', saveOptions);
document.getElementById('easterEggs').addEventListener('change', saveOptions);

document.getElementById('resetBtn').addEventListener('click', resetOptions);
