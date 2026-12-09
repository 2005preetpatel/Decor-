// tools/sound-extract.swift — copy a film's soundtrack into its own small
// .m4a file, WITHOUT re-encoding it (the original AAC samples, untouched).
// Uses only Apple's built-in AVFoundation. (tools/ is not deployed.)
//
// Build once:   swiftc -swift-version 5 -O tools/sound-extract.swift -o /tmp/sound-extract
// Inspect:      /tmp/sound-extract <film.mp4> --info
// Run:          /tmp/sound-extract <film.mp4> <out.m4a>
//
// The home page plays the film's sound from this file rather than from the
// film itself, so the picture can always start at once (a muted film may
// play by itself; sound may not) and the music loops without a gap
// (assets/film.js). It is cut from the same file the computer film plays,
// so its clock is the film's clock.
import Foundation
import AVFoundation

func fail(_ s: String) -> Never {
    FileHandle.standardError.write((s + "\n").data(using: .utf8)!)
    exit(1)
}

let a = CommandLine.arguments
guard a.count >= 3 else { fail("usage: sound-extract <film> <out.m4a>  |  sound-extract <film> --info") }
let asset = AVURLAsset(url: URL(fileURLWithPath: a[1]))

if a[2] == "--info" {
    print(String(format: "duration %.3fs", CMTimeGetSeconds(asset.duration)))
    for t in asset.tracks {
        var line = String(format: "%@ track %d: %.3fs from %.3fs, %.0f kbps", t.mediaType.rawValue, t.trackID,
                          CMTimeGetSeconds(t.timeRange.duration), CMTimeGetSeconds(t.timeRange.start), t.estimatedDataRate / 1000)
        if let f = t.formatDescriptions.first {
            let desc = f as! CMFormatDescription
            let sub = CMFormatDescriptionGetMediaSubType(desc)
            let fourcc = String(bytes: [UInt8((sub >> 24) & 255), UInt8((sub >> 16) & 255), UInt8((sub >> 8) & 255), UInt8(sub & 255)], encoding: .ascii) ?? "?"
            line += " " + fourcc
            if let asbd = CMAudioFormatDescriptionGetStreamBasicDescription(desc)?.pointee {
                line += String(format: " %.0f Hz %d ch", asbd.mSampleRate, asbd.mChannelsPerFrame)
            }
        }
        print(line)
    }
    exit(0)
}

guard let src = asset.tracks(withMediaType: .audio).first else { fail("no sound in this film") }
let dst = URL(fileURLWithPath: a[2])
let comp = AVMutableComposition()
guard let ca = comp.addMutableTrack(withMediaType: .audio, preferredTrackID: kCMPersistentTrackID_Invalid) else { fail("no track made") }
do { try ca.insertTimeRange(src.timeRange, of: src, at: .zero) } catch { fail("sound: \(error)") }

try? FileManager.default.removeItem(at: dst)
guard let ex = AVAssetExportSession(asset: comp, presetName: AVAssetExportPresetPassthrough) else { fail("no export session") }
ex.outputURL = dst
ex.outputFileType = .m4a
ex.shouldOptimizeForNetworkUse = true
let sem = DispatchSemaphore(value: 0)
ex.exportAsynchronously { sem.signal() }
sem.wait()
if ex.status != .completed { fail("export failed: \(String(describing: ex.error))") }
let bytes = (try? FileManager.default.attributesOfItem(atPath: dst.path)[.size] as? Int) ?? 0
print(String(format: "ok %@  %.2fs  %.2f MB  (original sound, not re-encoded)",
             dst.lastPathComponent, CMTimeGetSeconds(src.timeRange.duration), Double(bytes) / 1_048_576))
