// Local folders: read and written in place through the File System Access API (showDirectoryPicker: Chrome and Edge on
// desktop, recent Chrome on Android), or, in a browser without it (Firefox, Safari, every iPhone browser), read whole
// and once from <input type="file" webkitdirectory>: a read-only snapshot, whose edits are downloaded instead.
// Nothing of a folder is stored: a reload forgets it, as a page cannot open a folder again by itself.

import {decodeContent} from './github.js'

/** Whether this browser can open a folder to write to it. */
export const canWriteFolders = () => typeof window.showDirectoryPicker === 'function'

// GitHub serves a file's contents up to 100 MB; a bigger local file is not opened either
const MAX_SIZE = 100 * 1024 * 1024
const mb = (n) => `${Math.round(n / 1024 / 1024)} MB`

/** Git's own folder (or, in a worktree or a submodule, file): never listed. */
const isGitEntry = (name) => name === '.git'

const parentOf = (path) => path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : ''
const nameOf = (path) => path.slice(path.lastIndexOf('/') + 1)

/**
 * Asks for a folder: a LocalFolder, or null when the choice is cancelled. Without showDirectoryPicker, a webkitdirectory
 * input reads all its files at once.
 */
export async function pickFolder() {
    if (canWriteFolders()) {
        try {
            return new LocalFolder({handle: await window.showDirectoryPicker({id: 'jetdiff'})})
        } catch (e) {
            if (e.name === 'AbortError') return null
            throw e
        }
    }
    return new Promise((resolve, reject) => {
        const input = document.createElement('input')
        input.type = 'file'
        input.webkitdirectory = true
        input.multiple = true
        input.onchange = () => {
            const files = [...input.files]
            if (!files.length) return reject(new Error('The folder has no files: the browser gives a page none of an empty folder'))
            resolve(LocalFolder.fromFiles(files))
        }
        input.addEventListener('cancel', () => resolve(null))
        input.click()
    })
}

/**
 * What was dropped on the page (a drop event's `dataTransfer`, read while the event runs): {folders: [LocalFolder], files:
 * [File]}. A folder is writable where the browser hands out its handle (getAsFileSystemHandle: Chrome, Edge), else a
 * read-only copy read whole (webkitGetAsEntry).
 */
export async function droppedItems(dt) {
    const items = [...dt.items].filter((i) => i.kind === 'file')
    // each item can be read only while the drop event runs: both asked for now, awaited after
    const handles = items.map((i) => (canWriteFolders() ? i.getAsFileSystemHandle?.() : null))
    const entries = items.map((i) => i.webkitGetAsEntry?.())
    const files = items.map((i) => i.getAsFile())
    const out = {folders: [], files: []}
    for (let k = 0; k < items.length; k++) {
        const handle = await handles[k]?.catch(() => null)
        if (handle?.kind === 'directory') out.folders.push(new LocalFolder({handle}))
        else if (!handle && entries[k]?.isDirectory) out.folders.push(await LocalFolder.fromEntry(entries[k]))
        else if (files[k]) out.files.push(files[k])
    }
    return out
}

const readEntries = (reader) => new Promise((resolve, reject) => reader.readEntries(resolve, reject))
const entryFile = (entry) => new Promise((resolve, reject) => entry.file(resolve, reject))

/** Why a read or a write failed, in plain words. */
function failure(e, folder) {
    const why = {
        NotAllowedError: `${folder.name} may not be ${folder.writable ? 'written' : 'read'} here: the browser did not allow it`,
        NotFoundError: 'it is not on the disk any more',
        NoModificationAllowedError: 'another program has it open, or it is read-only on the disk',
        QuotaExceededError: 'the disk is full',
        TypeMismatchError: 'a folder there has the same name',
        NotReadableError: 'the browser could not read it (it may have changed since the folder was opened)',
    }[e?.name]
    return why || e?.message || String(e)
}

export class FolderError extends Error {
    /** `kind`: 'refused' (no permission to write), 'changed' (on disk since read), 'gesture' (permission needs a click) */
    constructor(message, kind = '') {
        super(message)
        this.kind = kind
    }
}

/**
 * A folder opened here, and what was done to it in this tab: the edits (path -> text), the files made here (`added`),
 * each file as first read, and what is on the disk as far as this tab knows.
 */
export class LocalFolder {
    /** `handle`: a FileSystemDirectoryHandle; else `files`, a read-only snapshot (path -> File) named `name`. */
    constructor({handle = null, files = null, name = handle?.name}) {
        this.handle = handle
        this.files = files
        this.name = name
        this.writable = !!handle
        this.git = files ? [...files.keys()].some((p) => p.startsWith('.git/')) : false
        this.edits = new Map()
        this.added = new Set()
        this.first = new Map() // path -> the promise of its content as first read
        this.firstText = new Map() // path -> its text as first read
        this.disk = new Map() // path -> its text on the disk as this tab last read or wrote it, null when it is gone
        this.downloaded = new Map() // a snapshot's: path -> its text as last downloaded
        this.errors = new Map() // path -> why its last save failed: {message, kind}
        this.saving = Promise.resolve()
    }

    /**
     * A snapshot from a webkitdirectory input's files (`webkitRelativePath`: the folder's name, then the path); a
     * browser that picks files, not a folder, gives no paths: the files picked are the folder then.
     */
    static fromFiles(list) {
        const picked = !list[0].webkitRelativePath
        const name = picked ? 'Files picked' : list[0].webkitRelativePath.split('/')[0]
        const files = new Map()
        for (const f of list) {
            const path = picked ? f.name : f.webkitRelativePath.split('/').slice(1).join('/')
            if (path) files.set(path, f)
        }
        const folder = new LocalFolder({files, name})
        // .git is kept out of every listing, once known to be there
        for (const p of [...files.keys()]) if (p.split('/').some(isGitEntry)) files.delete(p)
        return folder
    }

    /** A read-only copy of a dropped folder (a FileSystemDirectoryEntry), its files read whole, .git left out. */
    static async fromEntry(root) {
        const files = new Map()
        let git = false
        const visit = async (dir, pre) => {
            const reader = dir.createReader()
            // readEntries gives a folder's entries a batch at a time, then an empty one
            for (let batch; (batch = await readEntries(reader)).length;) {
                for (const e of batch) {
                    if (isGitEntry(e.name)) {
                        if (!pre) git = true
                        continue
                    }
                    if (e.isDirectory) await visit(e, pre + e.name + '/')
                    else files.set(pre + e.name, await entryFile(e))
                }
            }
        }
        await visit(root, '')
        const folder = new LocalFolder({files, name: root.name})
        folder.git = git
        return folder
    }

    async dirHandle(path, create = false) {
        let dir = this.handle
        for (const part of path ? path.split('/') : []) dir = await dir.getDirectoryHandle(part, {create})
        return dir
    }

    /**
     * The files and folders right in the folder `path` ('' for the root): {files: [{path, status: ''}], dirs: [{path}]};
     * .git left out (the root's says the folder is a git repository).
     */
    async list(path) {
        const pre = path ? path + '/' : ''
        const files = [], dirs = []
        if (this.files) {
            const seen = new Set()
            for (const p of this.files.keys()) {
                if (!p.startsWith(pre)) continue
                const rest = p.slice(pre.length), cut = rest.indexOf('/')
                if (cut < 0) files.push({path: p, status: ''})
                else if (!seen.has(rest.slice(0, cut))) {
                    seen.add(rest.slice(0, cut))
                    dirs.push({path: pre + rest.slice(0, cut)})
                }
            }
            return {files, dirs}
        }
        const dir = await this.dirHandle(path)
        for await (const [name, h] of dir.entries()) {
            if (isGitEntry(name)) {
                if (!path) this.git = true
                continue
            }
            if (h.kind === 'file') files.push({path: pre + name, status: ''})
            else dirs.push({path: pre + name})
        }
        return {files, dirs}
    }

    /** The names in the folder `dir`: a Set (TypeScript's import resolution). */
    async names(dir) {
        const {files, dirs} = await this.list(dir)
        return new Set([...files, ...dirs].map((e) => nameOf(e.path)))
    }

    /** All the files of the snapshot, with no folder to read later: {files, dirs: []}. */
    all() {
        return {files: [...this.files.keys()].map((path) => ({path, status: ''})), dirs: []}
    }

    async file(path) {
        if (this.files) {
            const f = this.files.get(path)
            if (!f) throw new FolderError(`${path} is not in ${this.name}`)
            return f
        }
        const dir = await this.dirHandle(parentOf(path))
        return (await dir.getFileHandle(nameOf(path))).getFile()
    }

    /** The content of `path` on the disk now, as decodeContent gives it. */
    async read(path) {
        let f
        try {
            f = await this.file(path)
        } catch (e) {
            throw e instanceof FolderError ? e : new FolderError(`${path}: ${failure(e, this)}`)
        }
        if (f.size > MAX_SIZE) throw new FolderError(`${path} is ${mb(f.size)}: jetdiff opens files up to ${mb(MAX_SIZE)}, as GitHub serves them`)
        return decodeContent(new Uint8Array(await f.arrayBuffer()))
    }

    /** The content of `path` as first read in this tab (read now, the first time). */
    original(path) {
        if (!this.first.has(path)) {
            const p = this.read(path).then((c) => {
                if (!c.binary) {
                    this.firstText.set(path, c.text)
                    if (!this.disk.has(path)) this.disk.set(path, c.text)
                }
                return c
            })
            this.first.set(path, p)
            p.catch(() => { if (this.first.get(path) === p) this.first.delete(path) })
        }
        return this.first.get(path)
    }

    /** Whether a file or a folder has the path `path`. */
    async exists(path) {
        if (this.files) return this.files.has(path) || [...this.files.keys()].some((p) => p.startsWith(path + '/'))
        try {
            const dir = await this.dirHandle(parentOf(path))
            for await (const name of dir.keys()) if (name === nameOf(path)) return true
            return false
        } catch {
            return false
        }
    }

    /** What `path` is to be: its edit, else its text as first read; null for a file made here and rolled back. */
    wanted(path) {
        if (this.edits.has(path)) return this.edits.get(path)
        return this.firstText.has(path) ? this.firstText.get(path) : null
    }

    /** The paths whose text is not on the disk yet (in a snapshot: edits not downloaded as they are now). */
    unsaved() {
        if (!this.writable) return [...this.edits.keys()].filter((p) => this.edits.get(p) !== this.downloaded.get(p))
        return [...new Set([...this.edits.keys(), ...this.disk.keys()])].filter((p) => {
            const want = this.wanted(p)
            return this.disk.has(p) ? this.disk.get(p) !== want : want !== null
        })
    }

    /** Asks for permission to write, once; a FolderError when it is not given. */
    async writePermission() {
        const h = this.handle
        if (!h.queryPermission || await h.queryPermission({mode: 'readwrite'}) === 'granted') return
        let answer
        try {
            answer = await h.requestPermission({mode: 'readwrite'})
        } catch {
            // the browser asks only right after a click or a key
            throw new FolderError(`Saving to ${this.name} needs your permission: Save All (${navigator.platform.startsWith('Mac') ? '⌘S' : 'Ctrl+S'}) asks for it`, 'gesture')
        }
        if (answer !== 'granted') throw new FolderError(`You did not allow jetdiff to save in ${this.name}: your edits are kept in this tab only, not on the disk`, 'refused')
    }

    /**
     * Writes the unsaved files among `paths` (all by default), one save at a time: {saved: [path], failed: [{path,
     * message, kind}]}. A file changed on the disk since this tab read or wrote it is not overwritten (kind 'changed'),
     * unless `force`.
     */
    save(paths = null, {force = false} = {}) {
        const run = this.saving.then(() => this._save(paths, force))
        this.saving = run.catch(() => {})
        return run
    }

    async _save(paths, force) {
        const todo = this.unsaved().filter((p) => !paths || paths.includes(p))
        const saved = [], failed = []
        if (!todo.length) return {saved, failed}
        try {
            await this.writePermission()
        } catch (e) {
            for (const path of todo) failed.push({path, message: e.message, kind: e.kind})
            for (const f of failed) this.errors.set(f.path, f)
            return {saved, failed}
        }
        for (const path of todo) {
            const want = this.wanted(path)
            try {
                if (!force) await this.checkDisk(path)
                if (want === null) await (await this.dirHandle(parentOf(path))).removeEntry(nameOf(path))
                else await this.write(path, want)
                this.disk.set(path, want)
                this.errors.delete(path)
                saved.push(path)
            } catch (e) {
                const f = {path, message: e instanceof FolderError ? e.message : `${path} could not be saved: ${failure(e, this)}`, kind: e.kind || ''}
                this.errors.set(path, f)
                failed.push(f)
            }
        }
        return {saved, failed}
    }

    /** Throws when `path` on the disk is not what this tab last read or wrote there. */
    async checkDisk(path) {
        const expected = this.disk.has(path) ? this.disk.get(path) : null
        let now = null
        try {
            const c = decodeContent(new Uint8Array(await (await this.file(path)).arrayBuffer()))
            now = c.binary ? undefined : c.text
        } catch (e) {
            if (e.name !== 'NotFoundError' && e.name !== 'TypeMismatchError') throw e
        }
        if (now === expected) return
        const what = expected === null ? 'was made on the disk meanwhile' : now === null ? 'was deleted on the disk meanwhile' : 'changed on the disk since jetdiff read it'
        throw new FolderError(`${path} ${what}: not overwritten`, 'changed')
    }

    /** Writes the bytes of a binary file (copied from another folder) to `path` at once. */
    async writeBytes(path, bytes) {
        await this.writePermission()
        try {
            await this.write(path, bytes)
        } catch (e) {
            throw new FolderError(`${path} could not be saved: ${failure(e, this)}`)
        }
        this.forget(path)
    }

    /** Deletes the file `path` from the disk at once. */
    async remove(path) {
        await this.writePermission()
        try {
            await (await this.dirHandle(parentOf(path))).removeEntry(nameOf(path))
        } catch (e) {
            throw new FolderError(`${path} could not be deleted: ${failure(e, this)}`)
        }
        this.forget(path)
    }

    /** Forgets what this tab knew of `path`: it is read from the disk again. */
    forget(path) {
        for (const m of [this.edits, this.first, this.firstText, this.disk, this.errors, this.downloaded]) m.delete(path)
        this.added.delete(path)
    }

    /** `content`: a text, or bytes. */
    async write(path, content) {
        const dir = await this.dirHandle(parentOf(path), true)
        const w = await (await dir.getFileHandle(nameOf(path), {create: true})).createWritable()
        // the file is replaced only on close: a failed write leaves it as it was
        try {
            await w.write(content)
            await w.close()
        } catch (e) {
            await w.abort().catch(() => {})
            throw e
        }
    }

    /** The files of `paths` were downloaded (a snapshot's Save), with the texts `texts` (path -> text). */
    markDownloaded(paths, texts) {
        for (const p of paths) this.downloaded.set(p, texts.get(p))
    }

    /** Forgets the files as first read that have no edit: they are read from the disk again (Reload). */
    refresh() {
        const unsaved = new Set(this.unsaved())
        for (const p of [...this.first.keys()]) {
            if (this.edits.has(p) || unsaved.has(p)) continue
            this.first.delete(p)
            this.firstText.delete(p)
            this.disk.delete(p)
        }
    }

    /**
     * Every file of the folder, .git left out: Map path -> size, read folder by folder. `onProgress(count)`; stops with
     * an AbortError when `signal` aborts.
     */
    async walk({signal, onProgress = () => {}} = {}) {
        const out = new Map()
        if (this.files) {
            for (const [p, f] of this.files) out.set(p, f.size)
            onProgress(out.size)
            return out
        }
        const visit = async (dir, pre) => {
            for await (const [name, h] of dir.entries()) {
                signal?.throwIfAborted()
                if (isGitEntry(name)) {
                    if (!pre) this.git = true
                    continue
                }
                if (h.kind === 'directory') await visit(h, pre + name + '/')
                else {
                    out.set(pre + name, (await h.getFile()).size)
                    if (out.size % 50 === 0) onProgress(out.size)
                }
            }
        }
        await visit(this.handle, '')
        onProgress(out.size)
        return out
    }

    /** The bytes of `path` on the disk now. */
    async bytes(path) {
        return new Uint8Array(await (await this.file(path)).arrayBuffer())
    }
}

const utf8 = new TextEncoder()

/** What `folder` is to be, as far as this tab knows: its files on the disk (`walked`, path -> size), with its edits. */
function withEdits(folder, walked) {
    for (const [p, text] of folder.edits) walked.set(p, utf8.encode(text).length)
    return walked
}

/** The bytes of `path` in `folder`: its edit's, else the disk's. */
const contentOf = (folder, path) => folder.edits.has(path) ? utf8.encode(folder.edits.get(path)) : folder.bytes(path)

// the files of the same size compared at once: over a network disk (sshfs) a read waits mostly on the network
const READS = 4

const sameBytes = (a, b) => {
    if (a.length !== b.length) return false
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false
    return true
}

/**
 * The files that differ between the folders `left` and `right`, as IntelliJ's Compare Directories finds them: added (in
 * `right` only), removed (in `left` only) and modified (sizes first, then contents); files the same are left out. A
 * folder's edits count as its files (a read-only copy's are in this tab only). {files: [{path, status}], same: count}.
 * `onProgress({step, done, total})`; an AbortError when `signal` aborts.
 */
export async function compareFolders(left, right, {signal, onProgress = () => {}} = {}) {
    let listed = 0
    const counts = [0, 0]
    const [a, b] = await Promise.all([left, right].map(async (f, i) => withEdits(f, await f.walk({signal, onProgress: (n) => {
        counts[i] = n
        listed = counts[0] + counts[1]
        onProgress({step: 'Listing the files', done: listed, total: 0})
    }}))))
    const files = [], both = []
    for (const [p, size] of b) {
        if (!a.has(p)) files.push({path: p, status: 'added'})
        else if (a.get(p) !== size) files.push({path: p, status: 'modified'})
        else both.push(p)
    }
    for (const p of a.keys()) if (!b.has(p)) files.push({path: p, status: 'removed'})
    let done = 0, same = 0, next = 0
    const read = async () => {
        while (next < both.length) {
            signal?.throwIfAborted()
            const p = both[next++]
            const [x, y] = await Promise.all([contentOf(left, p), contentOf(right, p)])
            if (sameBytes(x, y)) same++
            else files.push({path: p, status: 'modified'})
            if (++done % 20 === 0 || done === both.length) onProgress({step: 'Comparing the files of the same size', done, total: both.length})
        }
    }
    await Promise.all(Array.from({length: Math.min(READS, both.length)}, read))
    return {files, same}
}
