import Testing
import Foundation
@testable import VercelCore

@Suite("Deployment model")
struct DeploymentModelTests {
    @Test("decodes v6 list response with meta")
    func decodesListResponse() throws {
        let json = """
        {
          "deployments": [
            {
              "uid": "dpl_abc",
              "name": "storefront",
              "url": "storefront.example.org",
              "state": "READY",
              "target": "production",
              "createdAt": 1784850000000,
              "meta": { "githubCommitMessage": "feat: ship", "githubCommitRef": "main" }
            },
            {
              "uid": "dpl_def",
              "name": "shop",
              "url": "shop.vercel.app",
              "state": "BUILDING",
              "target": null,
              "createdAt": 1784850001000
            }
          ]
        }
        """.data(using: .utf8)!

        let decoded = try JSONDecoder().decode(DeploymentsResponse.self, from: json)
        #expect(decoded.deployments.count == 2)
        #expect(decoded.deployments[0].state == .ready)
        #expect(decoded.deployments[0].meta?.githubCommitMessage == "feat: ship")
        #expect(decoded.deployments[1].target == nil)
        #expect(decoded.deployments[1].isLive)
        #expect(!decoded.deployments[0].isLive)
    }

    @Test("BLOCKED state decodes without crashing")
    func decodesBlockedState() throws {
        let json = """
        { "deployments": [ { "uid": "dpl_x", "name": "catalog", "url": "catalog.example.org",
          "state": "BLOCKED", "target": null, "createdAt": 1784850000000 } ] }
        """.data(using: .utf8)!
        let decoded = try JSONDecoder().decode(DeploymentsResponse.self, from: json)
        #expect(decoded.deployments[0].state == .blocked)
    }
}
