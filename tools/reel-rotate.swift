// tools/reel-rotate.swift — make a sideways phone reel play upright WITHOUT
// re-encoding it, so the picture is exactly the original's (same quality,
// same sound). Uses only Apple's built-in AVFoundation. (tools/ is not
// deployed; see .vercelignore.)
//
// Build once:   swiftc -swift-version 5 -O tools/reel-rotate.swift -o /tmp/reel-rotate
// Keyframes:    /tmp/reel-rotate <src> --keyframes
// Run:          /tmp/reel-rotate <src> <dst> <startSec> <endSec>
//
// The reels store landscape footage turned 90 degrees clockwise inside a
// 1080x1920 frame. Instead of turning every frame (which means re-encoding,
// and every re-encode loses a little detail), this copies the original
// video and audio samples untouched and writes a "display rotated 90 degrees
// counter-clockwise" matrix into the file, which browsers and players honour.
// The start is moved back to the nearest keyframe at or before <startSec>
// (a copied stream can only begin on one); the end is cut where asked. The
// file is written with its index first, so a browser can start playing at
// once.
import Foundation
import AVFoundation

func fail(_ s: String) -> Never {
    FileHandle.standardError.write((s + "\n").data(using: .utf8)!)
    exit(1)
}

let a = CommandLine.arguments
guard a.count >= 3 else { fail("usage: reel-rotate <src> <dst> <start> <end>  |  reel-rotate <src> --keyframes") }
let src = URL(fileURLWithPath: a[1])
let asset = AVURLAsset(url: src)
guard let vTrack = asset.tracks(withMediaType: .video).first else { fail("no video track") }

// Times (seconds) of the keyframes, read from the samples' sync flags.
func keyframes() -> [Double] {
    guard let reader = try? AVAssetReader(asset: asset) else { return [] }
    let out = AVAssetReaderTrackOutput(track: vTrack, outputSettings: nil)
    out.alwaysCopiesSampleData = false
    reader.add(out)
    reader.startReading()
    var times: [Double] = []
    while let sb = out.copyNextSampleBuffer() {
        var sync = true
        if let att = CMSampleBufferGetSampleAttachmentsArray(sb, createIfNecessary: false) as? [[CFString: Any]],
           let first = att.first, let notSync = first[kCMSampleAttachmentKey_NotSync] as? Bool, notSync { sync = false }
        if sync { times.append(CMTimeGetSeconds(CMSampleBufferGetPresentationTimeStamp(sb))) }
    }
    return times
}

if a[2] == "--keyframes" {
    print(keyframes().map { String(format: "%.2f", $0) }.joined(separator: " "))
    exit(0)
}
guard a.count >= 5, let startArg = Double(a[3]), let endArg = Double(a[4]) else { fail("usage: reel-rotate <src> <dst> <start> <end>") }
let dst = URL(fileURLWithPath: a[2])

let start = keyframes().filter { $0 <= startArg + 0.001 }.last ?? 0
let ts: CMTimeScale = 600
let total = CMTimeGetSeconds(asset.duration)
let range = CMTimeRange(start: CMTime(seconds: start, preferredTimescale: ts),
                        end: CMTime(seconds: min(endArg, total), preferredTimescale: ts))

let comp = AVMutableComposition()
guard let cv = comp.addMutableTrack(withMediaType: .video, preferredTrackID: kCMPersistentTrackID_Invalid) else { fail("no video track made") }
do { try cv.insertTimeRange(range, of: vTrack, at: .zero) } catch { fail("video: \(error)") }
// (x, y) -> (y, W - x): 90 degrees counter-clockwise, so the picture stands up.
let W = vTrack.naturalSize.width
cv.preferredTransform = CGAffineTransform(a: 0, b: -1, c: 1, d: 0, tx: 0, ty: W)
if let at = asset.tracks(withMediaType: .audio).first,
   let ca = comp.addMutableTrack(withMediaType: .audio, preferredTrackID: kCMPersistentTrackID_Invalid) {
    do { try ca.insertTimeRange(range, of: at, at: .zero) } catch { fail("audio: \(error)") }
}

try? FileManager.default.removeItem(at: dst)
guard let ex = AVAssetExportSession(asset: comp, presetName: AVAssetExportPresetPassthrough) else { fail("no export session") }
ex.outputURL = dst
ex.outputFileType = .mp4
ex.shouldOptimizeForNetworkUse = true
let sem = DispatchSemaphore(value: 0)
ex.exportAsynchronously { sem.signal() }
sem.wait()
if ex.status != .completed { fail("export failed: \(String(describing: ex.error))") }
let bytes = (try? FileManager.default.attributesOfItem(atPath: dst.path)[.size] as? Int) ?? 0
print(String(format: "ok %@  from %.2fs to %.2fs  %.1fs  %.1f MB  (original stream, rotated by flag)",
             dst.lastPathComponent, start, CMTimeGetSeconds(range.end), CMTimeGetSeconds(range.duration), Double(bytes) / 1_048_576))
