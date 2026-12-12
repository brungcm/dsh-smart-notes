#!/usr/bin/env node
// Fake ffmpeg for tests: writes a 1 s WAV to the last argument, or reports a missing audio stream.
import { appendFileSync, writeFileSync } from 'node:fs'
const args = process.argv.slice(2)
if (process.env.FAKE_TOOL_LOG) appendFileSync(process.env.FAKE_TOOL_LOG, JSON.stringify(['ffmpeg', ...args]) + '\n')
if (process.env.FAKE_FFMPEG_NOAUDIO) { process.stderr.write('Output file #0 does not contain any stream\n'); process.exit(1) }
const n = 16000
const b = Buffer.alloc(44 + n * 2)
b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVE', 8); b.write('fmt ', 12); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22)
b.writeUInt32LE(16000, 24); b.writeUInt32LE(32000, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40)
writeFileSync(args[args.length - 1], b)
