using Toper.AgentTeamOffice.Web.Office;

namespace Toper.AgentTeamOffice.Tests;

public class ToolClassifierTests
{
    [Theory]
    [InlineData("Read", ToolActivity.Library)]
    [InlineData("WebFetch", ToolActivity.Library)]
    [InlineData("ListMcpResourcesTool", ToolActivity.Library)]
    [InlineData("Edit", ToolActivity.Computer)]
    [InlineData("Bash", ToolActivity.Computer)]
    [InlineData("mcp__tfs__get_pull_request", ToolActivity.Computer)]
    [InlineData("Agent", ToolActivity.Ignored)]
    [InlineData("Task", ToolActivity.Ignored)]
    [InlineData(null, ToolActivity.Computer)]
    public void Classify_maps_tool_to_activity(string? tool, ToolActivity expected) =>
        Assert.Equal(expected, new ToolClassifier().Classify(tool));

    [Fact]
    public void Lists_are_configurable()
    {
        var c = new ToolClassifier(library: ["Bash"], libraryPrefixes: [], ignored: ["Read"]);
        Assert.Equal(ToolActivity.Library, c.Classify("Bash"));
        Assert.Equal(ToolActivity.Ignored, c.Classify("Read"));
        Assert.Equal(ToolActivity.Computer, c.Classify("ListMcpResourcesTool"));
    }
}
