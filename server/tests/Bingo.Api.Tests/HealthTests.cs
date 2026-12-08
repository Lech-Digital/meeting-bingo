using System.Net;
using System.Net.Http.Json;
using Microsoft.AspNetCore.Hosting;

namespace Bingo.Api.Tests;

/// <summary>GET /health: what the deploy and the uptime check see.</summary>
public sealed class HealthTests(ApiFactory app) : IClassFixture<ApiFactory>
{
    [Fact]
    public async Task Health_IsOk_AndReportsTheVersion()
    {
        using var http = app.CreateClient();

        var response = await http.GetAsync("/health");
        var body = await response.Content.ReadFromJsonAsync<Dictionary<string, string>>();

        response.StatusCode.Should().Be(HttpStatusCode.OK);
        body!["status"].Should().Be("ok");
        body["version"].Should().StartWith("0.1.0");
    }

    [Fact]
    public async Task Health_Is503_WhileThePlayCredentialIsMissing()
    {
        using var unconfigured = app.WithWebHostBuilder(b => b.UseSetting("GooglePlay:CredentialsJson", ""));
        using var http = unconfigured.CreateClient();

        var response = await http.GetAsync("/health");

        response.StatusCode.Should().Be(HttpStatusCode.ServiceUnavailable);
        (await response.Content.ReadFromJsonAsync<Dictionary<string, string>>())!["status"].Should().Be("play-not-configured");
    }
}
