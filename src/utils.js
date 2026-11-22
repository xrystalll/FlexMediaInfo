import { exec } from "child_process";

const PS_PLAY_PAUSE_SCRIPT = `$w = Add-Type -MemberDefinition '[DllImport("user32.dll")] public static extern void keybd_event(byte bVk, byte bScan, uint dwFlags, int dwExtraInfo);' -Name 'Win32Key' -Namespace 'Win32' -PassThru; $w::keybd_event(0xB3, 0, 0, 0); $w::keybd_event(0xB3, 0, 2, 0)`;
const ENCODED_PLAY_PAUSE_CMD = `powershell -NoProfile -NonInteractive -WindowStyle Hidden -EncodedCommand ${Buffer.from(PS_PLAY_PAUSE_SCRIPT, "utf16le").toString("base64")}`;

function toggleMediaPlayback() {
    exec(ENCODED_PLAY_PAUSE_CMD, (err, stdout, stderr) => {
        if (err) {
            logger.error("Failed to send media play/pause key:", stderr || err.message);
        }
    });
}

function roundRectPath(ctx, x, y, width, height, radius) {
    ctx.beginPath();
    ctx.moveTo(x + radius, y);
    ctx.lineTo(x + width - radius, y);
    ctx.arcTo(x + width, y, x + width, y + height, radius);
    ctx.lineTo(x + width, y + height - radius);
    ctx.arcTo(x + width, y + height, x, y + height, radius);
    ctx.lineTo(x + radius, y + height);
    ctx.arcTo(x, y + height, x, y, radius);
    ctx.lineTo(x, y + radius);
    ctx.arcTo(x, y, x + radius, y, radius);
    ctx.closePath();
}

function formatTime(totalSeconds) {
    if (!totalSeconds || isNaN(totalSeconds) || totalSeconds < 0) return "0:00";

    const seconds = Math.round(totalSeconds);
    const hrs = Math.floor(seconds / 3600);
    const mins = Math.floor((seconds % 3600) / 60);
    const secs = seconds % 60;

    const paddedSecs = secs < 10 ? `0${secs}` : secs;

    if (hrs > 0) {
        const paddedMins = mins < 10 ? `0${mins}` : mins;
        return `${hrs}:${paddedMins}:${paddedSecs}`;
    }

    return `${mins}:${paddedSecs}`;
}

function drawCoverPlaceholder(ctx, x, y, size, radius) {
    ctx.save();
    roundRectPath(ctx, x, y, size, size, radius);
    ctx.fillStyle = "#2A2A2A";
    ctx.fill();

    const iconSize = size * 0.58;
    const scale = iconSize / 24;
    const offsetX = x + (size - iconSize) / 2;
    const offsetY = y + (size - iconSize) / 2;

    ctx.translate(offsetX, offsetY);
    ctx.scale(scale, scale);
    ctx.fillStyle = "#757575";

    ctx.beginPath();
    ctx.arc(10, 17, 4, 0, Math.PI * 2);
    ctx.moveTo(12, 3);
    ctx.lineTo(18, 3);
    ctx.lineTo(18, 7);
    ctx.lineTo(14, 7);
    ctx.lineTo(14, 17);
    ctx.lineTo(12, 17);
    ctx.closePath();
    ctx.fill();

    ctx.restore();
}

function extractAccentColor(img) {
    try {
        const sampleCanvas = createCanvas(16, 16);
        const sampleCtx = sampleCanvas.getContext("2d");
        sampleCtx.drawImage(img, 0, 0, 16, 16);

        const data = sampleCtx.getImageData(0, 0, 16, 16).data;
        let bestColor = null;
        let maxScore = -1;

        for (let i = 0; i < data.length; i += 4) {
            const r = data[i];
            const g = data[i + 1];
            const b = data[i + 2];

            const max = Math.max(r, g, b);
            const min = Math.min(r, g, b);
            const delta = max - min;
            const brightness = (r + g + b) / 3;

            if (brightness < 25 || brightness > 235) continue;

            const score = delta * 1.5 + brightness * 0.3;

            if (score > maxScore) {
                maxScore = score;
                bestColor = { r, g, b };
            }
        }

        if (!bestColor) {
            return { r: 65, g: 65, b: 65 };
        }

        const dimFactor = 0.42;

        return {
            r: Math.round(bestColor.r * dimFactor),
            g: Math.round(bestColor.g * dimFactor),
            b: Math.round(bestColor.b * dimFactor)
        };
    } catch {
        return null;
    }
}

const MARQUEE_SEPARATOR = "     •     ";
const MARQUEE_STEP_PX = 4;

function drawScrollingText(ctx, text, x, y, maxWidth, font, color, offset) {
    if (!text || maxWidth <= 0) return;

    ctx.font = font;
    ctx.fillStyle = color;
    const textWidth = ctx.measureText(text).width;

    if (textWidth <= maxWidth) {
        ctx.fillText(text, x, y);
        return;
    }

    ctx.save();
    ctx.beginPath();
    ctx.rect(x, y - 22, maxWidth, 28);
    ctx.clip();

    const fullLoopText = text + MARQUEE_SEPARATOR;
    const loopWidth = ctx.measureText(fullLoopText).width;
    const drawX = x - offset;

    ctx.fillText(fullLoopText, drawX, y);

    if (drawX + loopWidth < x + maxWidth) {
        ctx.fillText(fullLoopText, drawX + loopWidth, y);
    }

    ctx.restore();
}

// Calculate next marquee step; returns true only if a redraw is needed
function advanceMarquee(mediaData, marqueeState, fonts, ctx, key) {
    const width = key.style?.width || 600;
    const height = key.style?.height || 60;
    const padding = 2;
    const rightPadding = 6;
    const progressHeight = 3;
    const artSize = height - padding * 2 - progressHeight;
    const textStartX = padding + artSize + 8;

    let timeBlockWidth = 0;

    if (mediaData.duration > 0) {
        ctx.font = `bold 14px ${fonts}`;
        const currentW = ctx.measureText(formatTime(mediaData.position)).width;
        ctx.font = `14px ${fonts}`;
        const totalW = ctx.measureText(` / ${formatTime(mediaData.duration)}`).width;
        timeBlockWidth = currentW + totalW + 10;
    }

    let needsRedraw = false;

    // 1. Check Title overflow
    const maxTitleWidth = mediaData.artist
        ? width - textStartX - rightPadding
        : width - textStartX - rightPadding - timeBlockWidth;

    ctx.font = `bold 19px ${fonts}`;
    const titleWidth = ctx.measureText(mediaData.title || "").width;

    if (titleWidth > maxTitleWidth && maxTitleWidth > 0) {
        if (marqueeState.titlePauseTicks > 0) {
            marqueeState.titlePauseTicks--;
        } else {
            const loopWidth = ctx.measureText(mediaData.title + MARQUEE_SEPARATOR).width;
            marqueeState.titleOffset += MARQUEE_STEP_PX;

            if (marqueeState.titleOffset >= loopWidth) {
                marqueeState.titleOffset = 0;
                marqueeState.titlePauseTicks = 10;
            }
            needsRedraw = true;
        }
    } else {
        marqueeState.titleOffset = 0;
    }

    // 2. Check Artist overflow
    if (mediaData.artist) {
        const maxArtistWidth = width - textStartX - rightPadding - timeBlockWidth;
        ctx.font = `14px ${fonts}`;
        const artistWidth = ctx.measureText(mediaData.artist).width;

        if (artistWidth > maxArtistWidth && maxArtistWidth > 0) {
            if (marqueeState.artistPauseTicks > 0) {
                marqueeState.artistPauseTicks--;
            } else {
                const loopWidth = ctx.measureText(mediaData.artist + MARQUEE_SEPARATOR).width;
                marqueeState.artistOffset += MARQUEE_STEP_PX;
                if (marqueeState.artistOffset >= loopWidth) {
                    marqueeState.artistOffset = 0;
                    marqueeState.artistPauseTicks = 10;
                }
                needsRedraw = true;
            }
        } else {
            marqueeState.artistOffset = 0;
        }
    } else {
        marqueeState.artistOffset = 0;
    }

    return needsRedraw;
}

export { toggleMediaPlayback, roundRectPath, formatTime, drawCoverPlaceholder, extractAccentColor, drawScrollingText, advanceMarquee };
