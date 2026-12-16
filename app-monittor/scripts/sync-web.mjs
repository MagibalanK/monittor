import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const appRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const webRoot = path.resolve(appRoot, '../web-monittor');
const webMobileDist = path.join(webRoot, 'build-mobile');
const appWww = path.join(appRoot, 'www');
const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const npxCmd = process.platform === 'win32' ? 'npx.cmd' : 'npx';

execFileSync(npmCmd, ['run', 'build:mobile'], {
	cwd: webRoot,
	stdio: 'inherit',
	env: process.env
});

if (!existsSync(webMobileDist)) {
	throw new Error(`Missing mobile build output at ${webMobileDist}`);
}

rmSync(appWww, { recursive: true, force: true });
cpSync(webMobileDist, appWww, { recursive: true });

if (existsSync(path.join(appRoot, 'android'))) {
	execFileSync(npxCmd, ['cap', 'sync', 'android'], {
		cwd: appRoot,
		stdio: 'inherit',
		env: process.env
	});
}
