// tools/reel-export.swift — turn a sideways phone reel upright, trim it, and
// re-encode it for the website. Uses only Apple's built-in AVFoundation, so
// nothing needs installing. (tools/ is not deployed; see .vercelignore.)
//
// Build once:   swiftc -swift-version 5 -O tools/reel-export.swift -o /tmp/reel-export
// Run:          /tmp/reel-export <src> <dst> wide|tall <startSec> <endSec> <videoBitsPerSec> <outW> <outH> [noaudio] [hevc] [audio=<file>] [zoom=<factor>]
//
// The source reels are 1080x1920 frames holding landscape footage turned 90
// degrees clockwise (they open on a "please rotate your phone" card). Turning
// them 90 degrees counter-clockwise gives the upright 1920x1080 picture.
//   wide  scales that whole picture down to outW x outH (16:9)
//   tall  crops the centre of it to outW:outH (9:16), for phones and the
//         vertical player
// Video is H.264 (plays everywhere), sound AAC stereo with a short fade at
// each end, and the file is written with its index first so a browser can
// start playing before it has the whole thing. "noaudio" drops the sound
// (for the silent clips that loop in the gallery frames). "hevc" writes HEVC
// (H.265) instead of H.264: the same picture quality in a much smaller file,
// for browsers that play it (Safari, Chrome, Edge); keep an H.264 copy too.
// "audio=<file>" takes the sound from another file instead, over the same
// time range (for a re-export of the same edit that lost its sound).
// "zoom=<factor>" (wide only) enlarges the picture from its bottom centre,
// cropping the top and sides: zoom=1.14 takes a logo stamped in the top-left
// corner out of the frame, as the home page used to do on screen.
import Foundation
import AVFoundation

func fail(_ s: String) -> Never {
    FileHandle.standardError.write((s + "\n").data(using: .utf8)!)
    exit(1)
}

let a = CommandLine.arguments
guard a.count >= 9,
      let start = Double(a[4]), let endArg = Double(a[5]),
      let vbr = Int(a[6]), let outW = Int(a[7]), let outH = Int(a[8]) else {
    fail("usage: reel-export <src> <dst> wide|tall <start> <end> <bitrate> <w> <h> [noaudio]")
}
let src = URL(fileURLWithPath: a[1]), dst = URL(fileURLWithPath: a[2]), mode = a[3]
let flags = Set(a.dropFirst(9))
let keepAudio = !flags.contains("noaudio")
let hevc = flags.contains("hevc")
let audioFile = flags.first(where: { $0.hasPrefix("audio=") }).map { String($0.dropFirst(6)) }
let zoom = flags.first(where: { $0.hasPrefix("zoom=") }).flatMap { Double($0.dropFirst(5)) } ?? 1

let asset = AVURLAsset(url: src)
guard let vTrack = asset.tracks(withMediaType: .video).first else { fail("no video track") }
let soundAsset = audioFile.map { AVURLAsset(url: URL(fileURLWithPath: $0)) } ?? asset
let aTrack = keepAudio ? soundAsset.tracks(withMediaType: .audio).first : nil
if keepAudio && audioFile != nil && aTrack == nil { fail("no sound in \(audioFile!)") }
let total = CMTimeGetSeconds(asset.duration)
let ts: CMTimeScale = 600
let range = CMTimeRange(start: CMTime(seconds: start, preferredTimescale: ts),
                        end: CMTime(seconds: min(endArg, total), preferredTimescale: ts))

// ---- picture: rotate upright, then scale (wide) or crop + scale (tall) ----
let W = vTrack.naturalSize.width
let H = vTrack.naturalSize.height
// (x, y) -> (y, W - x): 90 degrees counter-clockwise, in the y-down space
// video compositions use. The upright picture is H wide and W tall.
var t = CGAffineTransform(a: 0, b: -1, c: 1, d: 0, tx: 0, ty: W)
let upW = H, upH = W
if mode == "wide" {
    let s = CGFloat(outW) / upW * CGFloat(zoom)
    // Enlarged from the bottom centre: the extra width is shared by both
    // sides, the extra height comes off the top.
    t = t.concatenating(CGAffineTransform(scaleX: s, y: s))
         .concatenating(CGAffineTransform(translationX: -(upW * s - CGFloat(outW)) / 2, y: -(upH * s - CGFloat(outH))))
} else {
    let s = CGFloat(outH) / upH
    let cropW = CGFloat(outW) / s
    t = t.concatenating(CGAffineTransform(translationX: -(upW - cropW) / 2, y: 0))
         .concatenating(CGAffineTransform(scaleX: s, y: s))
}
let comp = AVMutableVideoComposition()
comp.renderSize = CGSize(width: outW, height: outH)
comp.frameDuration = vTrack.minFrameDuration.isValid && vTrack.minFrameDuration.seconds > 0
    ? vTrack.minFrameDuration : CMTime(value: 1, timescale: 25)
// Take each frame when the original has one (the composition's own clock can drop one in three).
comp.sourceTrackIDForFrameTiming = vTrack.trackID
let instr = AVMutableVideoCompositionInstruction()
instr.timeRange = CMTimeRange(start: .zero, duration: asset.duration)
let layer = AVMutableVideoCompositionLayerInstruction(assetTrack: vTrack)
layer.setTransform(t, at: .zero)
instr.layerInstructions = [layer]
comp.instructions = [instr]

// ---- reader ----
let reader: AVAssetReader
do { reader = try AVAssetReader(asset: asset) } catch { fail("reader: \(error)") }
reader.timeRange = range
let vOut = AVAssetReaderVideoCompositionOutput(
    videoTracks: [vTrack],
    videoSettings: [kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_420YpCbCr8BiPlanarVideoRange])
vOut.videoComposition = comp
vOut.alwaysCopiesSampleData = false
reader.add(vOut)

var aOut: AVAssetReaderAudioMixOutput? = nil
var aReader: AVAssetReader? = nil
if audioFile != nil, aTrack != nil {
    do { aReader = try AVAssetReader(asset: soundAsset) } catch { fail("sound reader: \(error)") }
    aReader!.timeRange = range
}
if let at = aTrack {
    let o = AVAssetReaderAudioMixOutput(audioTracks: [at], audioSettings: [AVFormatIDKey: kAudioFormatLinearPCM])
    let p = AVMutableAudioMixInputParameters(track: at)
    let fadeIn = CMTime(seconds: 0.3, preferredTimescale: ts), fadeOut = CMTime(seconds: 0.8, preferredTimescale: ts)
    p.setVolumeRamp(fromStartVolume: 0, toEndVolume: 1, timeRange: CMTimeRange(start: range.start, duration: fadeIn))
    p.setVolumeRamp(fromStartVolume: 1, toEndVolume: 0, timeRange: CMTimeRange(start: range.end - fadeOut, duration: fadeOut))
    let mix = AVMutableAudioMix(); mix.inputParameters = [p]
    o.audioMix = mix
    (aReader ?? reader).add(o)
    aOut = o
}

// ---- writer ----
try? FileManager.default.removeItem(at: dst)
let writer: AVAssetWriter
do { writer = try AVAssetWriter(outputURL: dst, fileType: .mp4) } catch { fail("writer: \(error)") }
writer.shouldOptimizeForNetworkUse = true
let vIn = AVAssetWriterInput(mediaType: .video, outputSettings: [
    AVVideoCodecKey: hevc ? AVVideoCodecType.hevc : AVVideoCodecType.h264,
    AVVideoWidthKey: outW,
    AVVideoHeightKey: outH,
    AVVideoCompressionPropertiesKey: [
        AVVideoAverageBitRateKey: vbr,
        AVVideoMaxKeyFrameIntervalKey: 50,
        AVVideoExpectedSourceFrameRateKey: 25,
    ].merging(hevc ? [:] : [AVVideoProfileLevelKey: AVVideoProfileLevelH264HighAutoLevel]) { x, _ in x } as [String: Any],
])
vIn.expectsMediaDataInRealTime = false
writer.add(vIn)
var aIn: AVAssetWriterInput? = nil
if aOut != nil {
    let i = AVAssetWriterInput(mediaType: .audio, outputSettings: [
        AVFormatIDKey: kAudioFormatMPEG4AAC,
        AVNumberOfChannelsKey: 2,
        AVSampleRateKey: 44100,
        AVEncoderBitRateKey: 256000,
    ])
    i.expectsMediaDataInRealTime = false
    writer.add(i)
    aIn = i
}

guard reader.startReading() else { fail("start reading: \(String(describing: reader.error))") }
if let r = aReader, !r.startReading() { fail("start reading sound: \(String(describing: r.error))") }
guard writer.startWriting() else { fail("start writing: \(String(describing: writer.error))") }
writer.startSession(atSourceTime: range.start)

let group = DispatchGroup()
func pump(_ input: AVAssetWriterInput, _ output: AVAssetReaderOutput, _ label: String) {
    group.enter()
    var done = false
    input.requestMediaDataWhenReady(on: DispatchQueue(label: label)) {
        if done { return }
        while input.isReadyForMoreMediaData {
            if let sb = output.copyNextSampleBuffer(), input.append(sb) { continue }
            done = true
            input.markAsFinished()
            group.leave()
            return
        }
    }
}
pump(vIn, vOut, "video")
if let i = aIn, let o = aOut { pump(i, o, "audio") }
group.wait()

let sem = DispatchSemaphore(value: 0)
writer.finishWriting { sem.signal() }
sem.wait()
if writer.status != .completed || reader.status == .failed {
    fail("failed: writer \(String(describing: writer.error)) reader \(String(describing: reader.error))")
}
let bytes = (try? FileManager.default.attributesOfItem(atPath: dst.path)[.size] as? Int) ?? 0
print(String(format: "ok %@  %dx%d  %.1fs  %.2f MB%@", dst.lastPathComponent, outW, outH,
             CMTimeGetSeconds(range.duration), Double(bytes) / 1_048_576, (keepAudio ? "" : "  (silent)") + (hevc ? "  (HEVC)" : "")))
