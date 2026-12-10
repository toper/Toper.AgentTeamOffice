using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Toper.AgentTeamOffice.Web.Data.Migrations
{
    /// <inheritdoc />
    public partial class AddPluginAccount : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<bool>(
                name: "IsPluginAccount",
                table: "Users",
                type: "INTEGER",
                nullable: false,
                defaultValue: false);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "IsPluginAccount",
                table: "Users");
        }
    }
}
