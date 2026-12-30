// swift-tools-version: 6.1

import PackageDescription

let package = Package(
    name: "VercelGlanceMac",
    platforms: [
        .macOS(.v15),
    ],
    products: [
        .executable(name: "VercelGlanceMac", targets: ["VercelGlanceMac"]),
    ],
    targets: [
        .target(
            name: "VercelCore",
            linkerSettings: [
                .linkedFramework("Security"),
            ]
        ),
        .executableTarget(
            name: "VercelGlanceMac",
            dependencies: ["VercelCore"]
        ),
        .testTarget(
            name: "VercelCoreTests",
            dependencies: ["VercelCore"]
        ),
    ]
)
