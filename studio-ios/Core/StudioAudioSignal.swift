import Foundation

// Technical integrity only. Speech/creative provenance comes from the authenticated
// renderer; this check cannot identify the speaker or distinguish music from speech.
struct StudioAudioSignal {
    private let windowSize: Int
    private var count = 0
    private var sum = 0.0
    private var squares = 0.0
    private var activeWindows = 0

    init(samplesPerSecond: Int) {
        windowSize = max(1, samplesPerSecond / 50)  // 20 ms
    }

    mutating func consume(pcm16LE data: Data) {
        data.withUnsafeBytes { (bytes: UnsafeRawBufferPointer) in
            for i in stride(from: 0, to: bytes.count - (bytes.count & 1), by: 2) {
                let sample = Double(Int16(bitPattern: UInt16(bytes[i]) | (UInt16(bytes[i + 1]) << 8)))
                sum += sample
                squares += sample * sample
                count += 1
                if count == windowSize {
                    let mean = sum / Double(count)
                    let variance = squares / Double(count) - mean * mean
                    // −48 dBFS AC RMS, for a total of at least 280 ms.
                    if variance > 128 * 128 { activeWindows += 1 }
                    count = 0
                    sum = 0
                    squares = 0
                }
            }
        }
    }

    var hasUsableSignal: Bool { activeWindows >= 14 }
}
