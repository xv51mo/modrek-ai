// swift-tools-version: 5.9
import PackageDescription
let package = Package(
    name: "WatadStudioContract",
    platforms: [.macOS(.v13), .iOS(.v17)],
    products: [.library(name: "WatadStudio", targets: ["WatadStudio"])],
    targets: [.target(name: "WatadStudio", path: "Core"),
              .testTarget(name: "WatadStudioTests", dependencies: ["WatadStudio"], path: "Tests")]
)
