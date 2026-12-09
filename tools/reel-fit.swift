// tools/reel-fit.swift — a horizontal reel as a full 9:16 vertical film
// (1080 x 1920), WITHOUT cropping the picture: the whole picture sits across
// the middle at full width, and the space above and below is filled with a
// softly blurred, darkened copy of the same moment (the way Instagram shows a
// horizontal video in Reels). For the Atelier row's vertical player.
// Uses only Apple's built-in AVFoundation and Core Image. (tools/ is not
// deployed.)
//
// Build once:   swiftc -swift-version 5 -O tools/reel-fit.swift -o /tmp/reel-fit
// Run:          /tmp/reel-fit <src> <dst.mp4> <startSec> <endSec> <videoBitsPerSec> [sideways] [audio=<file>]
//   sideways     the reel stores its horizontal picture turned 90 degrees
//                clockwise inside a tall frame (it opens on a "please rotate
//                your phone" card); turn it upright first
//   audio=<file> take the sound from another file, over the same time range
//
// H.264 High profile, AAC stereo 256 kb/s with a short fade at each end, index
// first so a browser can start playing at once.
import Foundation
import AVFoundation
import CoreImage

func fail(_ s: String) -> Never {
    FileHandle.standardError.write((s + "\n").data(using: .utf8)!)
    exit(1)
}

let a = CommandLine.arguments
guard a.count >= 6, let start = Double(a[3]), let endArg = Double(a[4]), let vbr = Int(a[5]) else {
    fail("usage: reel-fit <src> <dst.mp4> <start> <end> <bitrate> [sideways] [audio=<file>]")
}
let src = URL(fileURLWithPath: a[1]), dst = URL(fileURLWithPath: a[2])
let flags = Set(a.dropFirst(6))
let sideways = flags.contains("sideways")
let audioFile = flags.first(where: { $0.hasPrefix("audio=") }).map { String($0.dropFirst(6)) }

let OUT_W: CGFloat = 1080, OUT_H: CGFloat = 1920
let asset = AVURLAsset(url: src)
guard let vTrack = asset.tracks(withMediaType: .video).first else { fail("no video track") }
let soundAsset = audioFile.map { AVURLAsset(url: URL(fileURLWithPath: $0)) } ?? asset
let aTrack = soundAsset.tracks(withMediaType: .audio).first
let ts: CMTimeScale = 600
let total = CMTimeGetSeconds(asset.duration)
let range = CMTimeRange(start: CMTime(seconds: start, preferredTimescale: ts),
                        end: CMTime(seconds: min(endArg, total), preferredTimescale: ts))

// ---- picture: upright, the whole frame across the middle, a blurred fill behind
// No colour management: the pixels pass through untouched (it otherwise
// lightens the picture slightly), and the picture is scaled with Lanczos, the
// sharpest way to make it smaller.
let ci = CIContext(options: [.useSoftwareRenderer: false, .workingColorSpace: NSNull(), .outputColorSpace: NSNull()])
let canvas = CGRect(x: 0, y: 0, width: OUT_W, height: OUT_H)
let comp = AVMutableVideoComposition(asset: asset) { req in
    var img = req.sourceImage
    if sideways {
        // 90 degrees counter-clockwise (Core Image's y axis points up), then back to the origin.
        img = img.transformed(by: CGAffineTransform(rotationAngle: .pi / 2))
        img = img.transformed(by: CGAffineTransform(translationX: -img.extent.minX, y: -img.extent.minY))
    }
    let w = img.extent.width, h = img.extent.height
    // The whole picture, as wide as the frame, centred.
    let s = OUT_W / w
    let band = img.applyingFilter("CILanczosScaleTransform", parameters: [kCIInputScaleKey: s, kCIInputAspectRatioKey: 1.0])
        .transformed(by: CGAffineTransform(translationX: 0, y: ((OUT_H - h * s) / 2).rounded()))
    // The fill: the same moment enlarged to cover the frame, blurred and darkened.
    let f = max(OUT_H / h, OUT_W / w)
    let fill = img.transformed(by: CGAffineTransform(scaleX: f, y: f))
        .transformed(by: CGAffineTransform(translationX: (OUT_W - w * f) / 2, y: (OUT_H - h * f) / 2))
        .clampedToExtent()
        .applyingGaussianBlur(sigma: 38)
        .applyingFilter("CIColorControls", parameters: [kCIInputBrightnessKey: -0.12, kCIInputSaturationKey: 0.85])
        .cropped(to: canvas)
    req.finish(with: band.composited(over: fill).cropped(to: canvas), context: ci)
}
comp.renderSize = CGSize(width: OUT_W, height: OUT_H)
let fps = vTrack.nominalFrameRate > 0 ? vTrack.nominalFrameRate : 25
comp.frameDuration = CMTime(value: 1, timescale: CMTimeScale(fps.rounded()))
// Take each frame when the original has one (the composition's own clock can drop one in three).
comp.sourceTrackIDForFrameTiming = vTrack.trackID

// ---- reading
let reader: AVAssetReader
do { reader = try AVAssetReader(asset: asset) } catch { fail("reader: \(error)") }
reader.timeRange = range
let vOut = AVAssetReaderVideoCompositionOutput(videoTracks: [vTrack],
    videoSettings: [kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA])
vOut.videoComposition = comp
vOut.alwaysCopiesSampleData = false
reader.add(vOut)

var aReader: AVAssetReader? = nil
var aOut: AVAssetReaderAudioMixOutput? = nil
if let at = aTrack {
    if audioFile != nil {
        do { aReader = try AVAssetReader(asset: soundAsset) } catch { fail("sound reader: \(error)") }
        aReader!.timeRange = range
    }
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

// ---- writing
try? FileManager.default.removeItem(at: dst)
let writer: AVAssetWriter
do { writer = try AVAssetWriter(outputURL: dst, fileType: .mp4) } catch { fail("writer: \(error)") }
writer.shouldOptimizeForNetworkUse = true
let vIn = AVAssetWriterInput(mediaType: .video, outputSettings: [
    AVVideoCodecKey: AVVideoCodecType.h264,
    AVVideoWidthKey: Int(OUT_W),
    AVVideoHeightKey: Int(OUT_H),
    AVVideoCompressionPropertiesKey: [
        AVVideoAverageBitRateKey: vbr,
        AVVideoMaxKeyFrameIntervalKey: Int(fps.rounded()) * 2,
        AVVideoProfileLevelKey: AVVideoProfileLevelH264HighAutoLevel,
    ] as [String: Any],
])
vIn.expectsMediaDataInRealTime = false
writer.add(vIn)
var aIn: AVAssetWriterInput? = nil
if aOut != nil {
    let i = AVAssetWriterInput(mediaType: .audio, outputSettings: [
        AVFormatIDKey: kAudioFormatMPEG4AAC, AVNumberOfChannelsKey: 2, AVSampleRateKey: 48000, AVEncoderBitRateKey: 256000,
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
print(String(format: "ok %@  %dx%d  %.1fs  %.1f MB  (video %.1f Mb/s%@)", dst.lastPathComponent, Int(OUT_W), Int(OUT_H),
             CMTimeGetSeconds(range.duration), Double(bytes) / 1_048_576, Double(vbr) / 1_000_000, aOut != nil ? ", with sound" : ", silent"))
