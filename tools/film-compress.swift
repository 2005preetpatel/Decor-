// tools/film-compress.swift — make a copy of a video small enough for the
// admin page (Cloudinary's free plan takes videos up to 100 MB), at full HD,
// with its sound. Uses only Apple's built-in AVFoundation. (tools/ is not
// deployed.)
//
// Build once:   swiftc -swift-version 5 -O tools/film-compress.swift -o /tmp/film-compress
// Run:          /tmp/film-compress <src> <dst.mp4> [maxMB, default 95] [start=s] [end=s] [noaudio] [fps=n] [long=px] [tall] [top=px] [fill] [rot=ccw|cw]
//   start/end  keep only that part (seconds)    noaudio  drop the sound
//   fps        at most this many frames a second  long     the long side (default 1920)
//   tall       keep only the middle of a horizontal picture, cut to 9:16
//              (a vertical card from a horizontal film)
//   top=px     cut that many pixels off the top of the picture (as it is
//              seen, before scaling): a watermark burned into the top of a reel
//   fill       with top=px: also trim the sides so the picture stays 16:9, and
//              scale it back up to full HD (no strip of lost height)
//   rot=ccw    the footage is stored sideways (landscape inside a 1080x1920
//   rot=cw     frame, no rotation flag): turn it a quarter turn that way
//
// The picture is scaled down (never up) to fit full HD: 1920 x 1080 for a
// horizontal video, 1080 x 1920 for an upright one; a phone's rotation is
// applied, so the copy plays the right way up everywhere. The video bitrate
// is worked out from the length so the file lands just under maxMB, and is
// capped at 20 Mb/s (a short clip keeps all its quality; at full HD, 10 Mb/s
// and up is visually the same as the original). H.264 High profile, AAC
// stereo 192 kb/s, index first so a browser can start playing at once.
import Foundation
import AVFoundation

func fail(_ s: String) -> Never {
    FileHandle.standardError.write((s + "\n").data(using: .utf8)!)
    exit(1)
}

let a = CommandLine.arguments
guard a.count >= 3 else { fail("usage: film-compress <src> <dst.mp4> [maxMB] [start=s] [end=s] [noaudio] [fps=n] [long=px] [tall] [top=px] [fill] [rot=ccw|cw]") }
let src = URL(fileURLWithPath: a[1]), dst = URL(fileURLWithPath: a[2])
let rest = Array(a.dropFirst(3))
let maxMB = rest.first.flatMap { Double($0) } ?? 95
func opt(_ k: String) -> Double? { rest.first(where: { $0.hasPrefix(k + "=") }).flatMap { Double($0.dropFirst(k.count + 1)) } }
let noAudio = rest.contains("noaudio")

let asset = AVURLAsset(url: src)
guard let vTrack = asset.tracks(withMediaType: .video).first else { fail("no video in that file") }
let aTrack = noAudio ? nil : asset.tracks(withMediaType: .audio).first
let total = CMTimeGetSeconds(asset.duration)
let from = max(0, opt("start") ?? 0), to = min(total, opt("end") ?? total)
let range = CMTimeRange(start: CMTime(seconds: from, preferredTimescale: 600), end: CMTime(seconds: to, preferredTimescale: 600))
let seconds = to - from
guard seconds > 0 else { fail("could not read the length") }
let longSide = CGFloat(opt("long") ?? 1920), shortSide = longSide * 9 / 16

// The picture as it is meant to be seen (after the phone's rotation).
// "rot=ccw" / "rot=cw": the footage itself is stored sideways (a landscape
// film exported inside a 1080 x 1920 frame, with no rotation flag), so turn it.
let stored = vTrack.naturalSize
let rotOpt = rest.first(where: { $0.hasPrefix("rot=") }).map { String($0.dropFirst(4)) }
let turn: CGAffineTransform = rotOpt == "ccw" ? CGAffineTransform(a: 0, b: -1, c: 1, d: 0, tx: 0, ty: stored.width)
    : rotOpt == "cw" ? CGAffineTransform(a: 0, b: 1, c: -1, d: 0, tx: stored.height, ty: 0) : .identity
let t0 = vTrack.preferredTransform.concatenating(turn)
let shown = CGRect(origin: .zero, size: vTrack.naturalSize).applying(t0)
// "top": that strip comes off the top (an even number, so the size stays even).
let cropTop = CGFloat(Int(max(0, opt("top") ?? 0)) / 2 * 2)
let fullW = abs(shown.width), dispH = abs(shown.height) - cropTop
// "tall": only the middle 9:16 of a horizontal picture is kept.
let tall = rest.contains("tall") && fullW > dispH * 9 / 16
// "fill": with top=px on a horizontal picture, also trim the sides equally so
// it stays 16:9, and scale it back up to full HD (the strip taken off the
// top is made up by a small zoom, as the page used to do with CSS).
let fill = rest.contains("fill") && !tall && fullW > dispH * 16 / 9
let dispW = tall ? (dispH * 9 / 16).rounded() : fill ? (dispH * 16 / 9).rounded() : fullW
let cropX = (tall || fill) ? ((fullW - dispW) / 2).rounded() : 0
let long = max(dispW, dispH), short = min(dispW, dispH)
let scale = fill ? longSide / long : min(1, longSide / long, shortSide / short)
func even(_ v: CGFloat) -> Int { max(2, Int((v / 2).rounded()) * 2) }
let outW = even(dispW * scale), outH = even(dispH * scale)

// Bitrate: the whole budget, less the sound and a small allowance for the container.
let audioBps = aTrack != nil ? 192_000.0 : 0
let budgetBits = maxMB * 1_048_576 * 8 * 0.97
let videoBps = Int(min(20_000_000, max(1_500_000, budgetBits / seconds - audioBps)))

// Rotate upright (the transform's own offset puts the picture in view), then scale.
let t = t0.concatenating(CGAffineTransform(translationX: -shown.minX - cropX, y: -shown.minY - cropTop))
          .concatenating(CGAffineTransform(scaleX: scale, y: scale))
let comp = AVMutableVideoComposition()
comp.renderSize = CGSize(width: outW, height: outH)
let srcFps = vTrack.nominalFrameRate > 0 ? vTrack.nominalFrameRate : 30
let fps = min(Float(opt("fps") ?? 60), srcFps)
comp.frameDuration = CMTime(value: 1, timescale: CMTimeScale(min(60, max(24, fps.rounded()))))
// Take each frame when the original has one (otherwise the composition picks
// frames on its own clock and can drop one in three).
if opt("fps") == nil || fps >= srcFps { comp.sourceTrackIDForFrameTiming = vTrack.trackID }
let instr = AVMutableVideoCompositionInstruction()
instr.timeRange = CMTimeRange(start: .zero, duration: asset.duration)
let layer = AVMutableVideoCompositionLayerInstruction(assetTrack: vTrack)
layer.setTransform(t, at: .zero)
instr.layerInstructions = [layer]
comp.instructions = [instr]

let reader: AVAssetReader
do { reader = try AVAssetReader(asset: asset) } catch { fail("reader: \(error)") }
reader.timeRange = range
// Already upright and small enough: read the frames as they are, every one
// of them (going through a composition can drop frames from a 60 fps phone
// video). Otherwise turn and scale through the composition.
let pixels: [String: Any] = [kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_420YpCbCr8BiPlanarVideoRange]
let vOut: AVAssetReaderOutput
if t0.isIdentity && abs(scale - 1) < 0.001 && !tall && !fill && cropTop == 0 {
    let o = AVAssetReaderTrackOutput(track: vTrack, outputSettings: pixels)
    o.alwaysCopiesSampleData = false
    vOut = o
} else {
    let o = AVAssetReaderVideoCompositionOutput(videoTracks: [vTrack], videoSettings: pixels)
    o.videoComposition = comp
    o.alwaysCopiesSampleData = false
    vOut = o
}
reader.add(vOut)
var aOut: AVAssetReaderTrackOutput? = nil
if let at = aTrack {
    let o = AVAssetReaderTrackOutput(track: at, outputSettings: [AVFormatIDKey: kAudioFormatLinearPCM])
    reader.add(o)
    aOut = o
}

try? FileManager.default.removeItem(at: dst)
let writer: AVAssetWriter
do { writer = try AVAssetWriter(outputURL: dst, fileType: .mp4) } catch { fail("writer: \(error)") }
writer.shouldOptimizeForNetworkUse = true
let vIn = AVAssetWriterInput(mediaType: .video, outputSettings: [
    AVVideoCodecKey: AVVideoCodecType.h264,
    AVVideoWidthKey: outW,
    AVVideoHeightKey: outH,
    AVVideoCompressionPropertiesKey: [
        AVVideoAverageBitRateKey: videoBps,
        AVVideoMaxKeyFrameIntervalKey: Int(fps.rounded()) * 2,
        AVVideoProfileLevelKey: AVVideoProfileLevelH264HighAutoLevel,
    ] as [String: Any],
])
vIn.expectsMediaDataInRealTime = false
writer.add(vIn)
var aIn: AVAssetWriterInput? = nil
if aOut != nil {
    let i = AVAssetWriterInput(mediaType: .audio, outputSettings: [
        AVFormatIDKey: kAudioFormatMPEG4AAC, AVNumberOfChannelsKey: 2, AVSampleRateKey: 48000, AVEncoderBitRateKey: 192000,
    ])
    i.expectsMediaDataInRealTime = false
    writer.add(i)
    aIn = i
}

guard reader.startReading() else { fail("start reading: \(String(describing: reader.error))") }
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
let inBytes = (try? FileManager.default.attributesOfItem(atPath: src.path)[.size] as? Int) ?? 0
print(String(format: "ok %@  %dx%d  %.1fs  %.1f MB -> %.1f MB  (video %.1f Mb/s)",
             dst.lastPathComponent, outW, outH, seconds, Double(inBytes) / 1_048_576, Double(bytes) / 1_048_576, Double(videoBps) / 1_000_000))
