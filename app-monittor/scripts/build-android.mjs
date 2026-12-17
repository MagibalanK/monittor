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

const task =
	mode === 'bundle'
		? 'bundleRelease'
		: mode === 'test'
			? 'testDebugUnitTest'
			: 'assembleDebug';
execFileSync(gradlew, ['-p', androidDir, task], {
	cwd: appRoot,
	stdio: 'inherit',
	env
});
