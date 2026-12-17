import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const mode =
	process.argv[2] === 'bundle'
		? 'bundle'
		: process.argv[2] === 'test'
			? 'test'
			: 'debug';
const appRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const androidDir = path.join(appRoot, 'android');
const gradlew = path.join(androidDir, process.platform === 'win32' ? 'gradlew.bat' : 'gradlew');

function readJdkMajorVersion(javaHome) {
	if (!javaHome || !existsSync(path.join(javaHome, 'bin/javac'))) return null;
	const releasePath = path.join(javaHome, 'release');
	if (!existsSync(releasePath)) return null;
	try {
		const raw = readFileSync(releasePath, 'utf8');
		const match = raw.match(/^JAVA_VERSION="(\d+)(?:\.|")/m);
		return match ? Number(match[1]) : null;
	} catch {
		return null;
	}
}

function isCompatibleGradleJdk(javaHome) {
	const major = readJdkMajorVersion(javaHome);
	return major !== null && major >= 17 && major <= 24;
}

function resolveJavaHome() {
	if (isCompatibleGradleJdk(process.env.JAVA_HOME)) {
		return process.env.JAVA_HOME;
	}
	const home = process.env.HOME || '';
	const candidates = [path.join(home, '.jdks/temurin-21')];
	const jdksDir = path.join(home, '.jdks');
	if (existsSync(jdksDir)) {
		for (const entry of readdirSync(jdksDir, { withFileTypes: true })) {
			if (entry.isDirectory()) {
				candidates.push(path.join(jdksDir, entry.name));
			}
		}
	}
	candidates.push('/opt/android-studio/jbr');

	for (const candidate of candidates) {
		if (isCompatibleGradleJdk(candidate)) {
			return candidate;
		}
	}
	return process.env.JAVA_HOME;
}

function resolveAndroidSdk() {
	if (process.env.ANDROID_HOME && existsSync(process.env.ANDROID_HOME)) {
		return process.env.ANDROID_HOME;
	}
	const home = process.env.HOME || '';
	const defaultSdk = path.join(home, 'Android/Sdk');
	if (existsSync(defaultSdk)) return defaultSdk;
	return process.env.ANDROID_HOME;
}

const env = { ...process.env };
const javaHome = resolveJavaHome();
const androidHome = resolveAndroidSdk();
if (javaHome) env.JAVA_HOME = javaHome;
if (androidHome) {
	env.ANDROID_HOME = androidHome;
	env.ANDROID_SDK_ROOT = androidHome;
}
if (!env.GRADLE_OPTS) {
	env.GRADLE_OPTS = '-Djava.net.preferIPv4Stack=true';
}

function resolveStoreFilePath(rawPath) {
	if (!rawPath) return null;
	if (rawPath.startsWith('~/')) {
		return path.join(process.env.HOME || '', rawPath.slice(2));
	}
	return path.isAbsolute(rawPath) ? rawPath : path.resolve(androidDir, rawPath);
}

function validateReleaseSigningConfig() {
	const propsPath = path.join(androidDir, 'keystore.properties');
	const parsed = {};
	if (existsSync(propsPath)) {
		for (const line of readFileSync(propsPath, 'utf8').split(/\r?\n/)) {
			const trimmed = line.trim();
			if (!trimmed || trimmed.startsWith('#')) continue;
			const eqIdx = trimmed.indexOf('=');
			if (eqIdx === -1) continue;
			parsed[trimmed.slice(0, eqIdx).trim()] = trimmed.slice(eqIdx + 1).trim();
		}
	}

	const storeFile = resolveStoreFilePath(process.env.MONITTOR_KEYSTORE_PATH || parsed.storeFile);
	const storePassword = process.env.MONITTOR_KEYSTORE_PASSWORD || parsed.storePassword;
	const keyAlias = process.env.MONITTOR_KEY_ALIAS || parsed.keyAlias;
	const keyPassword = process.env.MONITTOR_KEY_PASSWORD || parsed.keyPassword;

	if (!storeFile || !storePassword || !keyAlias || !keyPassword) {
		console.error(
			[
				'Missing Android release signing configuration.',
				`Create ${propsPath} (see android/keystore.properties.example) with your upload keystore details before building a Play Store .aab.`
			].join('\n')
		);
		process.exit(1);
	}

	if (!existsSync(storeFile)) {
		console.error(`Configured upload keystore does not exist: ${storeFile}`);
		process.exit(1);
	}
}

const task =
	mode === 'bundle'
		? 'bundleRelease'
		: mode === 'test'
			? 'testDebugUnitTest'
			: 'assembleDebug';

if (mode === 'bundle') {
	validateReleaseSigningConfig();
}

execFileSync(gradlew, ['-p', androidDir, task], {
	cwd: appRoot,
	stdio: 'inherit',
	env
});

if (mode === 'bundle') {
	console.log(
		`\nSigned Play Store bundle ready: ${path.join(
			androidDir,
			'app/build/outputs/bundle/release/app-release.aab'
		)}`
	);
}
