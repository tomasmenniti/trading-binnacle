// Inicia el servidor (API) y la web (cliente) con un solo comando.
// Lanza Node directamente, sin pasar por cmd.exe ni por librerías externas.
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const vite = path.join(__dirname, 'client', 'node_modules', 'vite', 'bin', 'vite.js');
if (!fs.existsSync(vite) || !fs.existsSync(path.join(__dirname, 'server', 'node_modules'))) {
  console.error('Faltan dependencias. Ejecutá primero: npm run install:all');
  process.exit(1);
}

let stopping = false;
const procs = [];
const stop = (code = 0) => {
  stopping = true;
  procs.forEach(p => p.kill());
  process.exit(code);
};

[['api', 'server', ['--watch', 'index.js']], ['web', 'client', [vite]]].forEach(([name, dir, args]) => {
  const p = spawn(process.execPath, args, { cwd: path.join(__dirname, dir), stdio: 'inherit' });
  p.on('exit', code => {
    if (!stopping) { console.log(`[${name}] se detuvo (código ${code}). Cerrando todo.`); stop(code ?? 1); }
  });
  procs.push(p);
});

process.on('SIGINT', () => stop());
process.on('SIGTERM', () => stop());
