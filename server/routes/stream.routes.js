import express from "express";
import { spawn } from "child_process";
import path from "path";
import fs from "fs";

const router = express.Router();
const YT_ID_REGEX = /^[A-Za-z0-9_-]{11}$/;

router.get("/:ytId", (req, res) => {
    const ytId = req.params.ytId;
    if (!YT_ID_REGEX.test(ytId)) {
        return res.status(400).json({ error: "Invalid YouTube video id" });
    }

    const url = `https://www.youtube.com/watch?v=${ytId}`;

    let command = "python3";
    let args = [];
    let env = undefined;

    const renderPath = "/opt/render/project/src/yt-dlp-package";
    const binPath = path.resolve(process.cwd(), "bin", "yt-dlp");

    if (fs.existsSync(renderPath)) {
        command = "python3";
        args = ["-m", "yt_dlp"];
        env = { ...process.env, PYTHONPATH: renderPath };
    } else if (fs.existsSync(binPath)) {
        command = "python3";
        args = [binPath];
    } else {
        command = "yt-dlp";
    }

    const ytdlp = spawn(
        command,
        [...args, "-f", "bestaudio/best", "-o", "-", "--", url],
        env ? { env } : undefined
    );

    let cleanedUp = false;
    const stopChild = () => {
        if (cleanedUp) return;
        cleanedUp = true;
        if (!ytdlp.killed && ytdlp.exitCode === null) {
            try {
                ytdlp.kill("SIGKILL");
            } catch (_) {}
        }
    };

    const endResponse = () => {
        if (!res.writableEnded) {
            res.end();
        }
    };

    req.on("close", stopChild);
    res.on("close", stopChild);

    // Note: yt-dlp `-f bestaudio/best` can emit webm/opus or m4a containers.
    res.setHeader("Content-Type", "audio/mpeg");
    res.setHeader("Accept-Ranges", "none");

    ytdlp.stdout.pipe(res);

    ytdlp.stderr.on("data", (data) => {
        console.error(`yt-dlp stderr: ${data.toString().slice(0, 500)}`);
    });

    ytdlp.on("error", (error) => {
        console.error("Failed to start yt-dlp process:", error);
        stopChild();
        if (!res.headersSent) {
            return res.status(502).json({ error: "Failed to start stream" });
        }
        endResponse();
    });

    ytdlp.on("close", (code) => {
        cleanedUp = true;
        if (code !== 0 && code !== null) {
            console.error(`yt-dlp process exited with code ${code}`);
        }
        endResponse();
    });
});

export default router;
