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

    [Fact]
    public async Task Health_CanBeReadByTheWebApp()
    {
        using var http = app.CreateClient();
        using var request = new HttpRequestMessage(HttpMethod.Get, "/health");
        request.Headers.Add("Origin", "https://meeting-bingo-a52cc.web.app");

        var response = await http.SendAsync(request);

        response.Headers.GetValues("Access-Control-Allow-Origin").Should().Equal("https://meeting-bingo-a52cc.web.app");
    }

    [Fact]
    public async Task Health_IsNotReadableByOtherSites()
    {
        using var http = app.CreateClient();
        using var request = new HttpRequestMessage(HttpMethod.Get, "/health");
        request.Headers.Add("Origin", "https://example.com");

        var response = await http.SendAsync(request);

        response.Headers.Contains("Access-Control-Allow-Origin").Should().BeFalse();
    }
}
