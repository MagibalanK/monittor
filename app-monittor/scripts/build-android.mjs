import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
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

function resolveJavaHome() {
	if (process.env.JAVA_HOME && existsSync(path.join(process.env.JAVA_HOME, 'bin/javac'))) {
		return process.env.JAVA_HOME;
	}
	const home = process.env.HOME || '';
	const temurin21 = path.join(home, '.jdks/temurin-21');
	if (existsSync(path.join(temurin21, 'bin/javac'))) {
		return temurin21;
	}
	const studioJbr = '/opt/android-studio/jbr';
	if (existsSync(path.join(studioJbr, 'bin/javac'))) {
		return studioJbr;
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
